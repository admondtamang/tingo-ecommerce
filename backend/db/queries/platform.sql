-- ── Organizations ──────────────────────────────────────────────────

-- name: CreateOrganization :one
INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING *;

-- name: ListOrganizations :many
SELECT o.*,
       (SELECT count(*) FROM vendors v WHERE v.org_id = o.id)::int          AS vendor_count,
       (SELECT count(*) FROM org_memberships m WHERE m.org_id = o.id)::int  AS member_count
FROM organizations o
ORDER BY o.name;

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
UPDATE vendors SET location = $2, description = $3, logo_url = $4, banner_url = $5
WHERE id = $1
RETURNING *;

-- name: GetVendor :one
SELECT * FROM vendors WHERE id = $1;

-- name: ListVendorsForUser :many
-- The vendor switcher: every vendor of every organization the user belongs to.
SELECT v.id, v.name, v.slug, v.active, o.id AS org_id, o.name AS org_name, m.role
FROM org_memberships m
JOIN organizations o ON o.id = m.org_id
JOIN vendors v ON v.org_id = o.id
WHERE m.user_id = $1
ORDER BY o.name, v.name;

-- name: ListAllVendors :many
SELECT v.*, o.name AS org_name,
       (SELECT count(*) FROM products p WHERE p.vendor_id = v.id AND p.status <> 'archived')::int AS product_count
FROM vendors v
JOIN organizations o ON o.id = v.org_id
ORDER BY o.name, v.name;

-- ── Coupons ────────────────────────────────────────────────────────

-- name: ListCoupons :many
SELECT * FROM coupons ORDER BY created_at DESC;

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
