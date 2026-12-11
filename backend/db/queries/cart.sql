-- name: GetCartByUser :one
SELECT * FROM carts WHERE user_id = $1;

-- name: GetCartByTokenHash :one
SELECT * FROM carts WHERE token_hash = $1;

-- name: CreateUserCart :one
INSERT INTO carts (user_id) VALUES ($1)
ON CONFLICT (user_id) DO UPDATE SET updated_at = carts.updated_at
RETURNING *;

-- name: CreateGuestCart :one
INSERT INTO carts (token_hash) VALUES ($1) RETURNING *;

-- name: LockCart :one
SELECT * FROM carts WHERE id = $1 FOR UPDATE;

-- name: BumpCartVersion :one
UPDATE carts SET version = version + 1, updated_at = now() WHERE id = $1 RETURNING version;

-- name: SetCartCoupon :exec
UPDATE carts SET coupon_id = $2 WHERE id = $1;

-- name: SetCartCustomer :exec
UPDATE carts SET customer = $2 WHERE id = $1;

-- name: DeleteCart :exec
DELETE FROM carts WHERE id = $1;

-- name: ListCartLines :many
-- Everything the calculator needs, read fresh on every request.
SELECT ci.id AS item_id, ci.quantity, ci.created_at,
       pv.id AS variant_id, pv.sku, pv.size, pv.stock,
       p.id AS product_id, p.slug, p.title, p.color, p.image_url, p.price_cents, p.status AS product_status,
       p.cod_eligible,
       v.id AS vendor_id, v.name AS vendor_name, v.cod_enabled AS vendor_cod_enabled, v.active AS vendor_active,
       v.commission_bps
FROM cart_items ci
JOIN product_variants pv ON pv.id = ci.variant_id
JOIN products p ON p.id = pv.product_id
JOIN vendors v ON v.id = p.vendor_id
WHERE ci.cart_id = $1
ORDER BY ci.created_at, ci.id;

-- name: GetPurchasableVariant :one
SELECT pv.id, pv.stock, p.status AS product_status, v.active AS vendor_active
FROM product_variants pv
JOIN products p ON p.id = pv.product_id
JOIN vendors v ON v.id = p.vendor_id
WHERE pv.id = $1;

-- name: GetCartItem :one
SELECT * FROM cart_items WHERE id = $1 AND cart_id = $2;

-- name: GetCartItemByVariant :one
SELECT * FROM cart_items WHERE cart_id = $1 AND variant_id = $2;

-- name: UpsertCartItem :one
INSERT INTO cart_items (cart_id, variant_id, quantity) VALUES ($1, $2, $3)
ON CONFLICT (cart_id, variant_id) DO UPDATE SET quantity = EXCLUDED.quantity
RETURNING *;

-- name: SetCartItemQuantity :execrows
UPDATE cart_items SET quantity = $3 WHERE id = $1 AND cart_id = $2;

-- name: DeleteCartItem :execrows
DELETE FROM cart_items WHERE id = $1 AND cart_id = $2;

-- name: MergeCartItems :exec
-- Moves a guest cart's lines into the user's cart, summing quantities.
INSERT INTO cart_items (cart_id, variant_id, quantity)
SELECT @target_cart_id::uuid, g.variant_id, g.quantity
FROM cart_items g
WHERE g.cart_id = @source_cart_id::uuid
ON CONFLICT (cart_id, variant_id) DO UPDATE SET quantity = cart_items.quantity + EXCLUDED.quantity;

-- name: DeleteIdleGuestCarts :execrows
-- Guest carts nobody touched since @idle_before. Items go with them (ON DELETE CASCADE).
DELETE FROM carts WHERE user_id IS NULL AND updated_at < @idle_before;
