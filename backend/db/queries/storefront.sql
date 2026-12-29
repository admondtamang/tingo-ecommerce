-- name: ListCategorySlugsForProducts :many
-- Category slugs of many products in one round trip (avoids N+1 on listings).
SELECT pc.product_id, c.slug
FROM product_categories pc
JOIN categories c ON c.id = pc.category_id
WHERE pc.product_id = ANY(@product_ids::uuid[])
ORDER BY pc.product_id, c.position, c.name;

-- name: GetVariantForCart :one
-- A variant with what the cart needs to accept it and to explain a refusal.
SELECT pv.id, pv.size, pv.stock, p.title, p.status AS product_status, v.active AS vendor_active,
       v.currency, p.currency AS price_currency
FROM product_variants pv
JOIN products p ON p.id = pv.product_id
JOIN vendors v ON v.id = p.vendor_id
WHERE pv.id = $1;
