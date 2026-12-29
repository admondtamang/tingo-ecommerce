-- ── Organizations ──────────────────────────────────────────────────

-- name: CreateOrganization :one
INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING *;

-- name: ListOrganizations :many
SELECT o.*,
       (SELECT count(*) FROM vendors v WHERE v.org_id = o.id)::int          AS vendor_count,
       (SELECT count(*) FROM org_memberships m WHERE m.org_id = o.id)::int  AS member_count,
       fv.id AS first_vendor_id
FROM organizations o
-- Members belong to the org; screens reach them through any of its vendors.
LEFT JOIN vendors fv ON fv.id = (SELECT v.id FROM vendors v WHERE v.org_id = o.id ORDER BY v.name, v.id LIMIT 1)
WHERE (sqlc.narg(q)::text IS NULL OR o.name ILIKE '%' || sqlc.narg(q) || '%' OR o.slug ILIKE '%' || sqlc.narg(q) || '%')
ORDER BY
  CASE WHEN @sort::text = 'name'        THEN o.name END ASC,
  CASE WHEN @sort::text = '-name'       THEN o.name END DESC,
  CASE WHEN @sort::text = 'created_at'  THEN o.created_at END ASC,
  CASE WHEN @sort::text = '-created_at' THEN o.created_at END DESC,
  o.name, o.id
LIMIT @lim OFFSET @off;

-- name: CountOrganizations :one
SELECT count(*) FROM organizations o
WHERE (sqlc.narg(q)::text IS NULL OR o.name ILIKE '%' || sqlc.narg(q) || '%' OR o.slug ILIKE '%' || sqlc.narg(q) || '%');

-- ── Members ────────────────────────────────────────────────────────

-- name: UpsertMembership :one
INSERT INTO org_memberships (org_id, user_id, role) VALUES ($1, $2, $3)
ON CONFLICT (org_id, user_id) DO UPDATE SET role = EXCLUDED.role
RETURNING *;

-- name: DeleteMembership :execrows
DELETE FROM org_memberships WHERE org_id = $1 AND user_id = $2;

-- name: ListMembers :many
SELECT u.id AS user_id, u.email, u.name, m.role, (u.password_hash IS NOT NULL)::bool AS has_password, m.created_at
FROM org_memberships m
JOIN users u ON u.id = m.user_id
WHERE m.org_id = $1
ORDER BY m.role, u.email;

-- name: GetMember :one
SELECT u.id AS user_id, u.email, u.name, m.role, (u.password_hash IS NOT NULL)::bool AS has_password, m.created_at
FROM org_memberships m
JOIN users u ON u.id = m.user_id
WHERE m.org_id = $1 AND m.user_id = $2;

-- ── Vendors ────────────────────────────────────────────────────────

-- name: CreateVendor :one
INSERT INTO vendors (org_id, name, slug, location, notification_email, cod_enabled, commission_bps, dispatch_sla)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
RETURNING *;

-- name: UpdateVendor :one
-- Full update, super admin only.
UPDATE vendors SET
    name = $2, location = $3, notification_email = $4, cod_enabled = $5,
    commission_bps = $6, dispatch_sla = $7, active = $8
WHERE id = $1
RETURNING *;

-- name: UpdateVendorProfile :one
-- What org members (owners and staff) edit: the vendor page. Platform
-- settings (commission, COD, active, notification email) stay with super admins.
UPDATE vendors SET location = $2, description = $3, logo_url = $4, banner_url = $5, theme = $6, photos = $7
WHERE id = $1
RETURNING *;

-- name: GetVendor :one
SELECT * FROM vendors WHERE id = $1;

-- name: ListVendorsForUser :many
-- The vendor switcher: every vendor of every organization the user belongs to.
SELECT v.id, v.name, v.slug, v.active, v.currency, o.id AS org_id, o.name AS org_name, m.role
FROM org_memberships m
JOIN organizations o ON o.id = m.org_id
JOIN vendors v ON v.org_id = o.id
WHERE m.user_id = $1
ORDER BY o.name, v.name;

-- name: ListAllVendors :many
SELECT v.*, o.name AS org_name, pc.product_count
FROM vendors v
JOIN organizations o ON o.id = v.org_id
CROSS JOIN LATERAL (SELECT count(*)::int AS product_count FROM products p
                    WHERE p.vendor_id = v.id AND p.status <> 'archived') pc
WHERE (sqlc.narg(q)::text IS NULL OR v.name ILIKE '%' || sqlc.narg(q) || '%' OR v.slug ILIKE '%' || sqlc.narg(q) || '%')
  AND (sqlc.narg(org_id)::uuid IS NULL OR v.org_id = sqlc.narg(org_id))
  AND (sqlc.narg(active)::bool IS NULL OR v.active = sqlc.narg(active))
ORDER BY
  CASE WHEN @sort::text = 'name'        THEN v.name END ASC,
  CASE WHEN @sort::text = '-name'       THEN v.name END DESC,
  CASE WHEN @sort::text = 'org'         THEN o.name END ASC,
  CASE WHEN @sort::text = '-org'        THEN o.name END DESC,
  CASE WHEN @sort::text = 'products'    THEN pc.product_count END ASC,
  CASE WHEN @sort::text = '-products'   THEN pc.product_count END DESC,
  CASE WHEN @sort::text = 'created_at'  THEN v.created_at END ASC,
  CASE WHEN @sort::text = '-created_at' THEN v.created_at END DESC,
  o.name, v.name, v.id
LIMIT @lim OFFSET @off;

-- name: CountAllVendors :one
SELECT count(*) FROM vendors v
WHERE (sqlc.narg(q)::text IS NULL OR v.name ILIKE '%' || sqlc.narg(q) || '%' OR v.slug ILIKE '%' || sqlc.narg(q) || '%')
  AND (sqlc.narg(org_id)::uuid IS NULL OR v.org_id = sqlc.narg(org_id))
  AND (sqlc.narg(active)::bool IS NULL OR v.active = sqlc.narg(active));

-- ── Coupons ────────────────────────────────────────────────────────

-- name: ListCoupons :many
SELECT * FROM coupons c
WHERE (sqlc.narg(q)::text IS NULL OR c.code::text ILIKE '%' || sqlc.narg(q) || '%')
  AND (sqlc.narg(active)::bool IS NULL OR c.active = sqlc.narg(active))
ORDER BY
  CASE WHEN @sort::text = 'code'        THEN c.code END ASC,
  CASE WHEN @sort::text = '-code'       THEN c.code END DESC,
  CASE WHEN @sort::text = 'used'        THEN c.used_count END ASC,
  CASE WHEN @sort::text = '-used'       THEN c.used_count END DESC,
  CASE WHEN @sort::text = 'expires_at'  THEN c.expires_at END ASC NULLS LAST,
  CASE WHEN @sort::text = '-expires_at' THEN c.expires_at END DESC NULLS LAST,
  CASE WHEN @sort::text = 'created_at'  THEN c.created_at END ASC,
  CASE WHEN @sort::text = '-created_at' THEN c.created_at END DESC,
  c.created_at DESC, c.id
LIMIT @lim OFFSET @off;

-- name: CountCoupons :one
SELECT count(*) FROM coupons c
WHERE (sqlc.narg(q)::text IS NULL OR c.code::text ILIKE '%' || sqlc.narg(q) || '%')
  AND (sqlc.narg(active)::bool IS NULL OR c.active = sqlc.narg(active));

-- name: CreateCoupon :one
INSERT INTO coupons (code, kind, value, min_subtotal_cents, max_uses, expires_at, active)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: UpdateCoupon :one
UPDATE coupons SET
    kind = $2, value = $3, min_subtotal_cents = $4, max_uses = $5, expires_at = $6, active = $7
WHERE id = $1
RETURNING *;

-- name: DeleteUnusedCoupon :execrows
DELETE FROM coupons WHERE id = $1 AND used_count = 0;

-- name: DeactivateCoupon :execrows
UPDATE coupons SET active = false WHERE id = $1;

-- name: GetCouponByCode :one
SELECT * FROM coupons WHERE code = $1;

-- name: GetCouponByID :one
SELECT * FROM coupons WHERE id = $1;

-- ── Categories ─────────────────────────────────────────────────────

-- name: CreateCategory :one
INSERT INTO categories (parent_id, name, slug, position) VALUES ($1, $2, $3, $4) RETURNING *;

-- name: UpdateCategory :one
UPDATE categories SET parent_id = $2, name = $3, slug = $4, position = $5 WHERE id = $1 RETURNING *;

-- name: DeleteCategory :execrows
-- Only an empty leaf: no sub-categories and no products.
DELETE FROM categories c WHERE c.id = $1
  AND NOT EXISTS (SELECT 1 FROM categories ch WHERE ch.parent_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM product_categories pc WHERE pc.category_id = c.id);

-- name: GetCategory :one
SELECT * FROM categories WHERE id = $1;

-- name: CategorySlugTaken :one
SELECT EXISTS (SELECT 1 FROM categories WHERE slug = @slug AND id <> @except_id)::bool;

-- name: OrgSlugTaken :one
SELECT EXISTS (SELECT 1 FROM organizations WHERE slug = $1)::bool;

-- name: VendorSlugTaken :one
SELECT EXISTS (SELECT 1 FROM vendors WHERE slug = $1)::bool;

-- name: LockOrgOwners :many
-- Owners of an org, locked, so two concurrent removals cannot both pass the last-owner check.
SELECT user_id FROM org_memberships WHERE org_id = $1 AND role = 'owner' ORDER BY user_id FOR UPDATE;

-- name: ListVendorNotificationEmails :many
-- Vendors among @ids that have a notification address set (checkout: one query, not one per vendor).
SELECT id, notification_email::text AS notification_email FROM vendors
WHERE id = ANY(@ids::uuid[]) AND notification_email IS NOT NULL AND btrim(notification_email) <> ''
ORDER BY id;

-- name: UpdateVendorShipping :one
UPDATE vendors SET cod_fee_cents = @cod_fee_cents, outside_valley_fee_cents = sqlc.narg(outside_valley_fee_cents),
                   shipping_carrier = sqlc.narg(shipping_carrier), ship_from_address_id = sqlc.narg(ship_from_address_id)
WHERE id = @id
RETURNING *;

-- name: GetShippingSettings :one
SELECT * FROM shipping_settings;

-- name: UpdateShippingSettings :one
UPDATE shipping_settings
SET standard_weight_g = @standard_weight_g, standard_length_mm = @standard_length_mm,
    standard_width_mm = @standard_width_mm, standard_height_mm = @standard_height_mm, updated_at = now()
RETURNING *;

-- name: GetShippingCarrier :one
SELECT * FROM shipping_carriers WHERE carrier = $1;

-- name: SaveShippingCarrier :one
INSERT INTO shipping_carriers (carrier, environment, credentials) VALUES (@carrier, @environment, @credentials)
ON CONFLICT (carrier) DO UPDATE SET environment = excluded.environment, credentials = excluded.credentials, updated_at = now()
RETURNING *;

-- name: DeleteShippingCarrier :exec
DELETE FROM shipping_carriers WHERE carrier = $1;

-- name: LockVendor :one
SELECT * FROM vendors WHERE id = $1 FOR UPDATE;

-- name: ShareVendorCurrency :one
-- A product save holds this lock: a currency switch waits for it, checkouts and other saves don't.
SELECT currency FROM vendors WHERE id = $1 FOR SHARE;

-- name: SwitchVendorCurrency :one
-- The delivery fees were typed in the old currency, and UPS quotes are in USD.
UPDATE vendors SET currency = $2, cod_fee_cents = 0, outside_valley_fee_cents = NULL, shipping_carrier = NULL
WHERE id = $1
RETURNING *;

-- name: HideVendorProducts :execrows
-- After a currency switch: nothing sells at a price typed in the old currency. The price and its
-- currency stay, so they still read right and are right again after switching back.
UPDATE products SET status = 'draft', updated_at = now()
WHERE vendor_id = $1 AND status = 'active';
