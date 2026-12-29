-- ── Storefront ─────────────────────────────────────────────────────

-- name: ListStoreProducts :many
-- Active products of active vendors; a category filter also matches its
-- children. Optionally one vendor's (vendor page). Price sorts put dollars
-- first both ways: amounts in different currencies do not compare.
SELECT p.id, p.slug, p.title, p.summary, p.color, p.image_url, p.price_cents, p.compare_at_cents,
       v.id AS vendor_id, v.name AS vendor_name, v.slug AS vendor_slug, v.currency
FROM products p
JOIN vendors v ON v.id = p.vendor_id
WHERE p.status = 'active' AND v.active
  AND (sqlc.narg(vendor_slug)::text IS NULL OR v.slug = sqlc.narg(vendor_slug))
  AND (sqlc.narg(category_slug)::text IS NULL OR EXISTS (
        SELECT 1
        FROM product_categories pc
        JOIN categories c ON c.id = pc.category_id
        LEFT JOIN categories parent ON parent.id = c.parent_id
        WHERE pc.product_id = p.id
          AND (c.slug = sqlc.narg(category_slug) OR parent.slug = sqlc.narg(category_slug))))
ORDER BY
  CASE WHEN @sort::text = '-created_at' THEN p.created_at END DESC,
  CASE WHEN @sort::text IN ('price', '-price') THEN v.currency <> 'USD' END,
  CASE WHEN @sort::text = 'price'       THEN p.price_cents END ASC,
  CASE WHEN @sort::text = '-price'      THEN p.price_cents END DESC,
  p.created_at, p.title, p.id
LIMIT @lim OFFSET @off;

-- name: CountStoreProducts :one
-- Same filters as ListStoreProducts.
SELECT count(*)
FROM products p
JOIN vendors v ON v.id = p.vendor_id
WHERE p.status = 'active' AND v.active
  AND (sqlc.narg(vendor_slug)::text IS NULL OR v.slug = sqlc.narg(vendor_slug))
  AND (sqlc.narg(category_slug)::text IS NULL OR EXISTS (
        SELECT 1
        FROM product_categories pc
        JOIN categories c ON c.id = pc.category_id
        LEFT JOIN categories parent ON parent.id = c.parent_id
        WHERE pc.product_id = p.id
          AND (c.slug = sqlc.narg(category_slug) OR parent.slug = sqlc.narg(category_slug))));

-- name: GetStoreProductBySlug :one
SELECT p.*, v.name AS vendor_name, v.slug AS vendor_slug, v.currency AS vendor_currency
FROM products p
JOIN vendors v ON v.id = p.vendor_id
WHERE p.slug = $1 AND p.status = 'active' AND v.active;

-- name: ListStoreVendors :many
-- The vendor directory: active vendors with at least one active product.
-- One page of them, or all without a limit (/v1).
SELECT v.id, v.name, v.slug, v.location, v.description, v.logo_url,
       count(p.id)::int AS product_count
FROM vendors v
JOIN products p ON p.vendor_id = v.id AND p.status = 'active'
WHERE v.active
GROUP BY v.id
ORDER BY CASE WHEN @sort::text = '-name' THEN v.name END DESC, v.name, v.id
LIMIT sqlc.narg(lim)::int OFFSET @off::int;

-- name: CountStoreVendors :one
-- Same vendors as ListStoreVendors.
SELECT count(*)
FROM vendors v
WHERE v.active AND EXISTS (SELECT 1 FROM products p WHERE p.vendor_id = v.id AND p.status = 'active');

-- name: GetStoreVendorBySlug :one
SELECT v.id, v.name, v.slug, v.location, v.description, v.logo_url, v.banner_url, v.dispatch_sla, v.cod_enabled, v.theme, v.photos,
       (SELECT count(*) FROM products p WHERE p.vendor_id = v.id AND p.status = 'active')::int AS product_count
FROM vendors v
WHERE v.slug = $1 AND v.active;

-- name: ListVariantsByProduct :many
SELECT * FROM product_variants WHERE product_id = $1 ORDER BY position, size;

-- name: ListStoreCategories :many
-- With a vendor: only those in which ListStoreProducts finds something of
-- theirs, so a category or the parent of one.
SELECT c.id, c.parent_id, c.name, c.slug
FROM categories c
WHERE sqlc.narg(vendor_slug)::text IS NULL OR c.id IN (
        SELECT unnest(ARRAY[own.id, own.parent_id])
        FROM products p
        JOIN vendors v ON v.id = p.vendor_id
        JOIN product_categories pc ON pc.product_id = p.id
        JOIN categories own ON own.id = pc.category_id
        WHERE p.status = 'active' AND v.active AND v.slug = sqlc.narg(vendor_slug))
ORDER BY c.position, c.name;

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

-- ── Vendor admin: one vendor's catalog ────────────────────────────

-- name: ListAdminProducts :many
-- One vendor's products, paged; sort is validated by httpx.ParseList.
SELECT p.id, p.slug, p.title, p.status, p.price_cents, p.image_url, p.updated_at,
       v.id AS vendor_id, v.name AS vendor_name, p.currency, st.total_stock,
       COALESCE((SELECT array_agg(c.name ORDER BY c.position)
                 FROM product_categories pc JOIN categories c ON c.id = pc.category_id
                 WHERE pc.product_id = p.id), '{}')::text[] AS category_names
FROM products p
JOIN vendors v ON v.id = p.vendor_id
CROSS JOIN LATERAL (SELECT COALESCE(sum(pv.stock), 0)::int AS total_stock
                    FROM product_variants pv WHERE pv.product_id = p.id) st
WHERE p.vendor_id = @vendor_id
  AND (sqlc.narg(status)::text IS NULL OR p.status = sqlc.narg(status))
  AND (sqlc.narg(q)::text IS NULL OR p.title ILIKE '%' || sqlc.narg(q) || '%')
  AND (sqlc.narg(category_id)::uuid IS NULL OR EXISTS (
        SELECT 1 FROM product_categories pc JOIN categories c ON c.id = pc.category_id
        WHERE pc.product_id = p.id AND (c.id = sqlc.narg(category_id) OR c.parent_id = sqlc.narg(category_id))))
ORDER BY
  CASE WHEN @sort::text = 'updated_at'  THEN p.updated_at END ASC,
  CASE WHEN @sort::text = '-updated_at' THEN p.updated_at END DESC,
  CASE WHEN @sort::text = 'title'       THEN p.title END ASC,
  CASE WHEN @sort::text = '-title'      THEN p.title END DESC,
  CASE WHEN @sort::text IN ('price', '-price') THEN p.currency END,
  CASE WHEN @sort::text = 'price'       THEN p.price_cents END ASC,
  CASE WHEN @sort::text = '-price'      THEN p.price_cents END DESC,
  CASE WHEN @sort::text = 'stock'       THEN st.total_stock END ASC,
  CASE WHEN @sort::text = '-stock'      THEN st.total_stock END DESC,
  p.updated_at DESC, p.id DESC
LIMIT @lim OFFSET @off;

-- name: CountAdminProducts :one
SELECT count(*) FROM products p
WHERE p.vendor_id = @vendor_id
  AND (sqlc.narg(status)::text IS NULL OR p.status = sqlc.narg(status))
  AND (sqlc.narg(q)::text IS NULL OR p.title ILIKE '%' || sqlc.narg(q) || '%')
  AND (sqlc.narg(category_id)::uuid IS NULL OR EXISTS (
        SELECT 1 FROM product_categories pc JOIN categories c ON c.id = pc.category_id
        WHERE pc.product_id = p.id AND (c.id = sqlc.narg(category_id) OR c.parent_id = sqlc.narg(category_id))));

-- name: GetProductForVendor :one
SELECT * FROM products WHERE id = @id AND vendor_id = @vendor_id;

-- name: CreateProduct :one
INSERT INTO products (vendor_id, title, slug, summary, description, color, image_url, status,
                      cod_eligible, currency, price_cents, compare_at_cents, attributes,
                      weight_g, length_mm, width_mm, height_mm, weight_unit, dim_unit, free_shipping)
VALUES (@vendor_id, @title, @slug, @summary, @description, @color, @image_url, @status,
        @cod_eligible, @currency, @price_cents, @compare_at_cents, @attributes,
        @weight_g, @length_mm, @width_mm, @height_mm, @weight_unit, @dim_unit, @free_shipping)
RETURNING *;

-- name: UpdateProduct :one
-- Optimistic: 0 rows when someone saved the product since @expected_updated_at was read.
UPDATE products SET
    title = @title, summary = @summary, description = @description, color = @color,
    image_url = @image_url, status = @status,
    currency = @currency, price_cents = @price_cents, compare_at_cents = @compare_at_cents,
    weight_g = @weight_g, length_mm = @length_mm, width_mm = @width_mm, height_mm = @height_mm,
    weight_unit = @weight_unit, dim_unit = @dim_unit, free_shipping = @free_shipping,
    updated_at = now()
WHERE id = @id AND updated_at = @expected_updated_at
RETURNING *;

-- name: LockProductForVendor :one
SELECT * FROM products WHERE id = @id AND vendor_id = @vendor_id
FOR UPDATE;

-- name: ProductSlugTaken :one
SELECT EXISTS (SELECT 1 FROM products WHERE slug = $1)::bool;

-- name: InsertVariant :exec
INSERT INTO product_variants (product_id, sku, size, position, stock) VALUES ($1, $2, $3, $4, $5);

-- name: UpdateVariantDetails :exec
UPDATE product_variants SET sku = @sku, position = @position WHERE product_id = @product_id AND size = @size;

-- name: AdjustVariantStock :execrows
-- Applies an admin's stock edit as a delta, so units sold meanwhile are not
-- overwritten. 0 rows => the result would go below zero.
UPDATE product_variants SET stock = stock + @delta::int
WHERE product_id = @product_id AND size = @size AND stock + @delta::int >= 0;

-- name: CountCategories :one
SELECT count(*)::int FROM categories WHERE id = ANY(@ids::uuid[]);

-- name: ArchiveProduct :execrows
UPDATE products SET status = 'archived', updated_at = now()
WHERE id = @id AND vendor_id = @vendor_id;

-- name: ClearProductCategories :exec
DELETE FROM product_categories WHERE product_id = $1;

-- name: AddProductCategories :exec
INSERT INTO product_categories (product_id, category_id)
SELECT @product_id::uuid, unnest(@category_ids::uuid[])
ON CONFLICT DO NOTHING;

-- name: DeleteVariantsExcept :exec
DELETE FROM product_variants WHERE product_id = @product_id AND NOT (size = ANY(@keep_sizes::text[]));

-- ── Platform: every vendor's products (read-only) ─────────────────

-- name: ListPlatformProducts :many
SELECT p.id, p.slug, p.title, p.status, p.price_cents, p.image_url, p.updated_at,
       v.id AS vendor_id, v.name AS vendor_name, p.currency, st.total_stock,
       COALESCE((SELECT array_agg(c.name ORDER BY c.position)
                 FROM product_categories pc JOIN categories c ON c.id = pc.category_id
                 WHERE pc.product_id = p.id), '{}')::text[] AS category_names
FROM products p
JOIN vendors v ON v.id = p.vendor_id
CROSS JOIN LATERAL (SELECT COALESCE(sum(pv.stock), 0)::int AS total_stock
                    FROM product_variants pv WHERE pv.product_id = p.id) st
WHERE (sqlc.narg(vendor_id)::uuid IS NULL OR p.vendor_id = sqlc.narg(vendor_id))
  AND (sqlc.narg(status)::text IS NULL OR p.status = sqlc.narg(status))
  AND (sqlc.narg(q)::text IS NULL OR p.title ILIKE '%' || sqlc.narg(q) || '%')
  AND (sqlc.narg(category_id)::uuid IS NULL OR EXISTS (
        SELECT 1 FROM product_categories pc JOIN categories c ON c.id = pc.category_id
        WHERE pc.product_id = p.id AND (c.id = sqlc.narg(category_id) OR c.parent_id = sqlc.narg(category_id))))
ORDER BY
  CASE WHEN @sort::text = 'updated_at'  THEN p.updated_at END ASC,
  CASE WHEN @sort::text = '-updated_at' THEN p.updated_at END DESC,
  CASE WHEN @sort::text = 'title'       THEN p.title END ASC,
  CASE WHEN @sort::text = '-title'      THEN p.title END DESC,
  CASE WHEN @sort::text IN ('price', '-price') THEN p.currency END,
  CASE WHEN @sort::text = 'price'       THEN p.price_cents END ASC,
  CASE WHEN @sort::text = '-price'      THEN p.price_cents END DESC,
  CASE WHEN @sort::text = 'stock'       THEN st.total_stock END ASC,
  CASE WHEN @sort::text = '-stock'      THEN st.total_stock END DESC,
  p.updated_at DESC, p.id DESC
LIMIT @lim OFFSET @off;

-- name: CountPlatformProducts :one
SELECT count(*) FROM products p
WHERE (sqlc.narg(vendor_id)::uuid IS NULL OR p.vendor_id = sqlc.narg(vendor_id))
  AND (sqlc.narg(status)::text IS NULL OR p.status = sqlc.narg(status))
  AND (sqlc.narg(q)::text IS NULL OR p.title ILIKE '%' || sqlc.narg(q) || '%')
  AND (sqlc.narg(category_id)::uuid IS NULL OR EXISTS (
        SELECT 1 FROM product_categories pc JOIN categories c ON c.id = pc.category_id
        WHERE pc.product_id = p.id AND (c.id = sqlc.narg(category_id) OR c.parent_id = sqlc.narg(category_id))));

-- ── Product images ──────────────────────────────────────────────────

-- name: ListImagesByProduct :many
SELECT id, product_id, url, s3_key, position, created_at FROM product_images
WHERE product_id = $1 ORDER BY position, created_at;

-- name: CountImagesByProduct :one
SELECT count(*)::int FROM product_images WHERE product_id = $1;

-- name: InsertProductImage :one
INSERT INTO product_images (product_id, url, s3_key, position)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: GetProductImage :one
SELECT * FROM product_images WHERE id = $1 AND product_id = $2;

-- name: DeleteProductImage :execrows
DELETE FROM product_images WHERE id = @id AND product_id = @product_id;

-- name: UpdateProductImagePosition :exec
UPDATE product_images SET position = @position WHERE id = @id AND product_id = @product_id;

-- name: SetProductImageURL :exec
UPDATE products SET image_url = @image_url, updated_at = now() WHERE id = @id;

-- name: SetVariantImageID :exec
UPDATE product_variants SET image_id = @image_id WHERE product_id = @product_id AND size = @size;
