-- ── Checkout (all run inside one transaction) ─────────────────────

-- name: DecrementStock :execrows
-- Conditional decrement: 0 rows => insufficient stock, the caller aborts.
UPDATE product_variants SET stock = stock - @qty::int
WHERE id = @id AND stock >= @qty::int;

-- name: ConsumeCoupon :execrows
-- Conditional increment: 0 rows => coupon exhausted/expired/inactive.
UPDATE coupons SET used_count = used_count + 1
WHERE id = $1 AND active
  AND (max_uses IS NULL OR used_count < max_uses)
  AND (expires_at IS NULL OR expires_at > now());

-- name: InsertOrder :one
INSERT INTO orders (user_id, access_key_hash, email, phone, customer_name, shipping_address, billing_address,
                    note, coupon_code, subtotal_cents, discount_cents, shipping_cents, total_cents, shipping_method, currency, delivery_area, site,
                    api_client_id, cart_token_hash)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
RETURNING *;

-- name: InsertVendorOrder :one
INSERT INTO vendor_orders (order_id, vendor_id, subtotal_cents, discount_cents, total_cents, commission_cents,
                           shipping_cents, shipping_detail)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
RETURNING *;

-- name: InsertOrderItem :exec
INSERT INTO order_items (order_id, vendor_order_id, product_id, variant_id, title, sku, size, color,
                         image_url, unit_price_cents, quantity, line_total_cents)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12);

-- ── Reads ──────────────────────────────────────────────────────────

-- name: GetOrderByNumber :one
SELECT * FROM orders WHERE number = $1;

-- name: GetOrderByID :one
SELECT * FROM orders WHERE id = $1;

-- name: ListOrderItems :many
SELECT * FROM order_items WHERE order_id = $1 ORDER BY title, size;

-- name: ListVendorOrdersForOrder :many
SELECT vo.*, v.name AS vendor_name, v.notification_email AS vendor_email
FROM vendor_orders vo
JOIN vendors v ON v.id = vo.vendor_id
WHERE vo.order_id = $1
ORDER BY v.name;

-- name: ListUserOrders :many
-- One page of a signed-in customer's order history.
SELECT o.number, o.total_cents, o.currency, o.created_at,
       (SELECT COALESCE(sum(oi.quantity), 0) FROM order_items oi WHERE oi.order_id = o.id)::int AS item_count,
       COALESCE((SELECT array_agg(DISTINCT vo.status) FROM vendor_orders vo WHERE vo.order_id = o.id), '{}')::text[] AS statuses
FROM orders o
WHERE o.user_id = @user_id
ORDER BY CASE WHEN @sort::text = 'created_at' THEN o.created_at END ASC, o.created_at DESC, o.id DESC
LIMIT @lim OFFSET @off;

-- name: CountUserOrders :one
SELECT count(*) FROM orders WHERE user_id = $1;

-- ── Vendor admin: one vendor's orders ─────────────────────────────

-- name: ListAdminVendorOrders :many
-- One vendor's orders, paged; sort is validated by httpx.ParseList.
SELECT vo.id, vo.status, vo.total_cents, vo.created_at, vo.updated_at,
       o.number, o.customer_name, o.email, o.phone, o.currency,
       v.id AS vendor_id, v.name AS vendor_name,
       (SELECT COALESCE(sum(oi.quantity), 0) FROM order_items oi WHERE oi.vendor_order_id = vo.id)::int AS item_count
FROM vendor_orders vo
JOIN orders o ON o.id = vo.order_id
JOIN vendors v ON v.id = vo.vendor_id
WHERE vo.vendor_id = @vendor_id
  AND (sqlc.narg(status)::text IS NULL OR vo.status = sqlc.narg(status))
  AND (sqlc.narg(q)::text IS NULL
       OR o.number ILIKE '%' || sqlc.narg(q) || '%'
       OR o.customer_name ILIKE '%' || sqlc.narg(q) || '%'
       OR o.email::text ILIKE '%' || sqlc.narg(q) || '%'
       OR right(regexp_replace(o.phone, '\D', '', 'g'), 10) = sqlc.narg(phone)::text)
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR vo.created_at >= sqlc.narg(created_from))
  AND (sqlc.narg(created_to)::timestamptz IS NULL OR vo.created_at < sqlc.narg(created_to))
ORDER BY
  CASE WHEN @sort::text = 'created_at'  THEN vo.created_at END ASC,
  CASE WHEN @sort::text = '-created_at' THEN vo.created_at END DESC,
  CASE WHEN @sort::text IN ('total', '-total') THEN o.currency END,
  CASE WHEN @sort::text = 'total'       THEN vo.total_cents END ASC,
  CASE WHEN @sort::text = '-total'      THEN vo.total_cents END DESC,
  CASE WHEN @sort::text = 'number'      THEN o.number END ASC,
  CASE WHEN @sort::text = '-number'     THEN o.number END DESC,
  CASE WHEN @sort::text = 'customer'    THEN o.customer_name END ASC,
  CASE WHEN @sort::text = '-customer'   THEN o.customer_name END DESC,
  vo.created_at DESC, vo.id DESC
LIMIT @lim OFFSET @off;

-- name: CountAdminVendorOrders :one
SELECT count(*) FROM vendor_orders vo JOIN orders o ON o.id = vo.order_id
WHERE vo.vendor_id = @vendor_id
  AND (sqlc.narg(status)::text IS NULL OR vo.status = sqlc.narg(status))
  AND (sqlc.narg(q)::text IS NULL
       OR o.number ILIKE '%' || sqlc.narg(q) || '%'
       OR o.customer_name ILIKE '%' || sqlc.narg(q) || '%'
       OR o.email::text ILIKE '%' || sqlc.narg(q) || '%'
       OR right(regexp_replace(o.phone, '\D', '', 'g'), 10) = sqlc.narg(phone)::text)
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR vo.created_at >= sqlc.narg(created_from))
  AND (sqlc.narg(created_to)::timestamptz IS NULL OR vo.created_at < sqlc.narg(created_to));

-- name: CountAdminVendorOrdersByStatus :many
-- Status chip counts: follow the search and dates, not the status filter.
SELECT vo.status, count(*)::int AS n
FROM vendor_orders vo JOIN orders o ON o.id = vo.order_id
WHERE vo.vendor_id = @vendor_id
  AND (sqlc.narg(q)::text IS NULL
       OR o.number ILIKE '%' || sqlc.narg(q) || '%'
       OR o.customer_name ILIKE '%' || sqlc.narg(q) || '%'
       OR o.email::text ILIKE '%' || sqlc.narg(q) || '%'
       OR right(regexp_replace(o.phone, '\D', '', 'g'), 10) = sqlc.narg(phone)::text)
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR vo.created_at >= sqlc.narg(created_from))
  AND (sqlc.narg(created_to)::timestamptz IS NULL OR vo.created_at < sqlc.narg(created_to))
GROUP BY vo.status;

-- name: LockVendorOrderForVendor :one
SELECT * FROM vendor_orders
WHERE id = @id AND vendor_id = @vendor_id
FOR UPDATE;

-- name: GetAdminVendorOrder :one
SELECT vo.*, o.number, o.user_id, o.customer_name, o.email, o.phone, o.shipping_address, o.billing_address, o.note, o.coupon_code,
       o.shipping_method, o.delivery_area, o.currency, v.name AS vendor_name
FROM vendor_orders vo
JOIN orders o ON o.id = vo.order_id
JOIN vendors v ON v.id = vo.vendor_id
WHERE vo.id = @id AND vo.vendor_id = @vendor_id;

-- name: ListVendorOrderItems :many
SELECT * FROM order_items WHERE vendor_order_id = $1 ORDER BY title, size;

-- name: UpdateVendorOrderStatus :one
UPDATE vendor_orders SET status = $2, updated_at = now() WHERE id = $1 RETURNING *;

-- name: SetTrackingNumber :exec
-- A new number starts without the old answer and is due at once; NULLs remove it.
UPDATE vendor_orders
SET tracking_carrier = sqlc.narg(carrier), tracking_number = sqlc.narg(number), tracking = NULL, updated_at = now(),
    tracking_next_check_at = CASE WHEN sqlc.narg(number)::text IS NULL THEN NULL ELSE now() END
WHERE id = @id;

-- name: ClaimTracking :many
-- Packages whose tracking is due, for one order or one vendor order (@id is either). Moving the next check first means
-- one of many readers asks the carrier; if that fails, the next reader after two minutes tries again.
UPDATE vendor_orders SET tracking_next_check_at = now() + interval '2 minutes'
WHERE (id = @id OR order_id = @id) AND tracking_next_check_at <= now() AND status <> 'cancelled'
RETURNING id, tracking_carrier::text AS carrier, tracking_number::text AS number;

-- name: SaveTracking :exec
-- Only while the number is still the one the carrier was asked about.
UPDATE vendor_orders
SET tracking = @tracking, tracking_next_check_at = CASE WHEN @delivered::bool THEN NULL ELSE now() + interval '30 minutes' END
WHERE id = @id AND tracking_carrier = @carrier::text AND tracking_number = @number::text;

-- name: InsertOrderEvent :exec
-- In the same transaction as the change it records.
INSERT INTO order_events (vendor_order_id, kind, was, value, actor_id, actor_name, by_admin)
VALUES ($1, $2, $3, $4, $5, $6, $7);

-- name: ListOrderEvents :many
SELECT * FROM order_events WHERE vendor_order_id = $1 ORDER BY id;

-- name: ListOrderEmails :many
-- The emails one vendor sees on its package: the shopper's confirmation, and what is about this package.
SELECT id, topic, COALESCE(payload->>'status', '')::text AS package_status, status, last_error, created_at, done_at FROM outbox
WHERE payload->>'order_id' = @order_id::text
  AND (topic = 'email.order_confirmation' OR payload->>'vendor_id' = @vendor_id::text)
ORDER BY id;

-- name: GetCustomerHistory :one
-- One vendor's other orders of the same customer: same account, email, or last 10 digits of the phone. A NULL matches
-- nothing. came_back is part of cancelled: it was out for delivery first (known since migration 00017).
SELECT count(*)::int AS orders,
       count(*) FILTER (WHERE vo.status = 'collected')::int AS collected,
       count(*) FILTER (WHERE vo.status = 'cancelled')::int AS cancelled,
       count(*) FILTER (WHERE vo.status IN ('pending', 'out_for_delivery'))::int AS open,
       count(*) FILTER (WHERE vo.status = 'cancelled' AND EXISTS (
           SELECT 1 FROM order_events e
           WHERE e.vendor_order_id = vo.id AND e.kind = 'status' AND e.was = 'out_for_delivery'))::int AS came_back
FROM orders o
JOIN vendor_orders vo ON vo.order_id = o.id
WHERE vo.vendor_id = @vendor_id AND o.id <> @order_id
  AND (o.user_id = sqlc.narg(user_id)::uuid
       OR o.email = sqlc.narg(email)::citext
       OR right(regexp_replace(o.phone, '\D', '', 'g'), 10) = sqlc.narg(phone)::text);

-- name: RetryOutbox :execrows
-- 0 rows: it did not fail, or someone already sent it again.
UPDATE outbox SET status = 'pending', attempts = 0, run_at = now(), last_error = NULL
WHERE id = @id AND status = 'dead' AND last_error IS DISTINCT FROM 'superseded';

-- name: RestockVariant :exec
UPDATE product_variants SET stock = stock + @qty::int WHERE id = @id;

-- name: ListVendorOrderRestock :many
-- Lines to put back on cancel; variant_id is NULL if the variant was deleted since.
SELECT variant_id, quantity FROM order_items
WHERE vendor_order_id = $1 AND variant_id IS NOT NULL
ORDER BY variant_id;

-- ── Platform: every vendor's orders (read-only) ───────────────────

-- name: ListPlatformVendorOrders :many
SELECT vo.id, vo.status, vo.total_cents, vo.created_at, vo.updated_at,
       o.number, o.customer_name, o.email, o.phone, o.currency,
       v.id AS vendor_id, v.name AS vendor_name,
       (SELECT COALESCE(sum(oi.quantity), 0) FROM order_items oi WHERE oi.vendor_order_id = vo.id)::int AS item_count
FROM vendor_orders vo
JOIN orders o ON o.id = vo.order_id
JOIN vendors v ON v.id = vo.vendor_id
WHERE (sqlc.narg(vendor_id)::uuid IS NULL OR vo.vendor_id = sqlc.narg(vendor_id))
  AND (sqlc.narg(status)::text IS NULL OR vo.status = sqlc.narg(status))
  AND (sqlc.narg(q)::text IS NULL
       OR o.number ILIKE '%' || sqlc.narg(q) || '%'
       OR o.customer_name ILIKE '%' || sqlc.narg(q) || '%'
       OR o.email::text ILIKE '%' || sqlc.narg(q) || '%'
       OR right(regexp_replace(o.phone, '\D', '', 'g'), 10) = sqlc.narg(phone)::text)
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR vo.created_at >= sqlc.narg(created_from))
  AND (sqlc.narg(created_to)::timestamptz IS NULL OR vo.created_at < sqlc.narg(created_to))
ORDER BY
  CASE WHEN @sort::text = 'created_at'  THEN vo.created_at END ASC,
  CASE WHEN @sort::text = '-created_at' THEN vo.created_at END DESC,
  CASE WHEN @sort::text IN ('total', '-total') THEN o.currency END,
  CASE WHEN @sort::text = 'total'       THEN vo.total_cents END ASC,
  CASE WHEN @sort::text = '-total'      THEN vo.total_cents END DESC,
  CASE WHEN @sort::text = 'number'      THEN o.number END ASC,
  CASE WHEN @sort::text = '-number'     THEN o.number END DESC,
  CASE WHEN @sort::text = 'customer'    THEN o.customer_name END ASC,
  CASE WHEN @sort::text = '-customer'   THEN o.customer_name END DESC,
  vo.created_at DESC, vo.id DESC
LIMIT @lim OFFSET @off;

-- name: CountPlatformVendorOrders :one
SELECT count(*) FROM vendor_orders vo JOIN orders o ON o.id = vo.order_id
WHERE (sqlc.narg(vendor_id)::uuid IS NULL OR vo.vendor_id = sqlc.narg(vendor_id))
  AND (sqlc.narg(status)::text IS NULL OR vo.status = sqlc.narg(status))
  AND (sqlc.narg(q)::text IS NULL
       OR o.number ILIKE '%' || sqlc.narg(q) || '%'
       OR o.customer_name ILIKE '%' || sqlc.narg(q) || '%'
       OR o.email::text ILIKE '%' || sqlc.narg(q) || '%'
       OR right(regexp_replace(o.phone, '\D', '', 'g'), 10) = sqlc.narg(phone)::text)
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR vo.created_at >= sqlc.narg(created_from))
  AND (sqlc.narg(created_to)::timestamptz IS NULL OR vo.created_at < sqlc.narg(created_to));

-- name: CountPlatformVendorOrdersByStatus :many
SELECT vo.status, count(*)::int AS n
FROM vendor_orders vo JOIN orders o ON o.id = vo.order_id
WHERE (sqlc.narg(vendor_id)::uuid IS NULL OR vo.vendor_id = sqlc.narg(vendor_id))
  AND (sqlc.narg(q)::text IS NULL
       OR o.number ILIKE '%' || sqlc.narg(q) || '%'
       OR o.customer_name ILIKE '%' || sqlc.narg(q) || '%'
       OR o.email::text ILIKE '%' || sqlc.narg(q) || '%'
       OR right(regexp_replace(o.phone, '\D', '', 'g'), 10) = sqlc.narg(phone)::text)
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR vo.created_at >= sqlc.narg(created_from))
  AND (sqlc.narg(created_to)::timestamptz IS NULL OR vo.created_at < sqlc.narg(created_to))
GROUP BY vo.status;
