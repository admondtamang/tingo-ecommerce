-- ── Storefront ─────────────────────────────────────────────────────

-- name: ListStoreProducts :many
-- Active products of active vendors; a category filter also matches its children.
SELECT p.id, p.slug, p.title, p.summary, p.color, p.image_url, p.price_cents, p.compare_at_cents,
       v.id AS vendor_id, v.name AS vendor_name
FROM products p
JOIN vendors v ON v.id = p.vendor_id
WHERE p.status = 'active' AND v.active
  AND (sqlc.narg(category_slug)::text IS NULL OR EXISTS (
        SELECT 1
        FROM product_categories pc
        JOIN categories c ON c.id = pc.category_id
        LEFT JOIN categories parent ON parent.id = c.parent_id
        WHERE pc.product_id = p.id
          AND (c.slug = sqlc.narg(category_slug) OR parent.slug = sqlc.narg(category_slug))))
ORDER BY p.created_at, p.title;

-- name: GetStoreProductBySlug :one
SELECT p.*, v.name AS vendor_name
FROM products p
JOIN vendors v ON v.id = p.vendor_id
WHERE p.slug = $1 AND p.status = 'active' AND v.active;

-- name: ListVariantsByProduct :many
SELECT * FROM product_variants WHERE product_id = $1 ORDER BY position, size;

-- name: ListCategories :many
SELECT c.*,
       (SELECT count(*) FROM product_categories pc WHERE pc.category_id = c.id)::int AS product_count
FROM categories c
ORDER BY c.position, c.name;

-- name: ListCategoriesForProduct :many
SELECT c.* FROM categories c
JOIN product_categories pc ON pc.category_id = c.id
WHERE pc.product_id = $1
ORDER BY c.position, c.name;

-- ── Org admin ──────────────────────────────────────────────────────

-- name: ListAdminProducts :many
SELECT p.id, p.slug, p.title, p.status, p.price_cents, p.image_url, p.updated_at,
       v.id AS vendor_id, v.name AS vendor_name,
       COALESCE((SELECT sum(pv.stock) FROM product_variants pv WHERE pv.product_id = p.id), 0)::int AS total_stock,
       COALESCE((SELECT array_agg(c.name ORDER BY c.position)
                 FROM product_categories pc JOIN categories c ON c.id = pc.category_id
                 WHERE pc.product_id = p.id), '{}')::text[] AS category_names
FROM products p
JOIN vendors v ON v.id = p.vendor_id
WHERE v.org_id = @org_id
  AND (sqlc.narg(vendor_id)::uuid IS NULL OR v.id = sqlc.narg(vendor_id))
  AND (sqlc.narg(status)::text IS NULL OR p.status = sqlc.narg(status))
  AND (sqlc.narg(q)::text IS NULL OR p.title ILIKE '%' || sqlc.narg(q) || '%')
ORDER BY p.updated_at DESC;

-- name: GetProductInOrg :one
SELECT p.* FROM products p
JOIN vendors v ON v.id = p.vendor_id
WHERE p.id = @id AND v.org_id = @org_id;

-- name: CreateProduct :one
INSERT INTO products (vendor_id, title, slug, summary, description, color, image_url, status,
                      cod_eligible, price_cents, compare_at_cents, attributes)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
RETURNING *;

-- name: UpdateProduct :one
UPDATE products SET
    vendor_id = $2, title = $3, slug = $4, summary = $5, description = $6, color = $7, image_url = $8,
    status = $9, cod_eligible = $10, price_cents = $11, compare_at_cents = $12, attributes = $13,
    updated_at = now()
WHERE id = $1
RETURNING *;

-- name: ArchiveProduct :execrows
UPDATE products p SET status = 'archived', updated_at = now()
FROM vendors v
WHERE p.id = @id AND v.id = p.vendor_id AND v.org_id = @org_id;

-- name: ClearProductCategories :exec
DELETE FROM product_categories WHERE product_id = $1;

-- name: AddProductCategories :exec
INSERT INTO product_categories (product_id, category_id)
SELECT @product_id::uuid, unnest(@category_ids::uuid[])
ON CONFLICT DO NOTHING;

-- name: UpsertVariant :one
INSERT INTO product_variants (product_id, sku, size, position, stock)
VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (product_id, size) DO UPDATE
SET sku = EXCLUDED.sku, position = EXCLUDED.position, stock = EXCLUDED.stock
RETURNING *;

-- name: DeleteVariantsExcept :exec
DELETE FROM product_variants WHERE product_id = @product_id AND NOT (size = ANY(@keep_sizes::text[]));
