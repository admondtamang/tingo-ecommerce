-- ── Outbox ─────────────────────────────────────────────────────────

-- name: EnqueueOutbox :exec
INSERT INTO outbox (topic, payload) VALUES ($1, $2);

-- name: ClaimOutbox :many
-- Lease-based claim: rows become invisible for 5 minutes. No long-lived
-- transaction is held while the email is sent; a crashed worker's rows
-- simply become visible again.
UPDATE outbox SET attempts = attempts + 1, run_at = now() + interval '5 minutes'
WHERE id IN (
    SELECT id FROM outbox
    WHERE status = 'pending' AND run_at <= now()
    ORDER BY id
    FOR UPDATE SKIP LOCKED
    LIMIT $1)
RETURNING *;

-- name: MarkOutboxDone :exec
UPDATE outbox SET status = 'done', done_at = now(), last_error = NULL WHERE id = $1;

-- name: MarkOutboxRetry :exec
UPDATE outbox SET run_at = $2, last_error = $3 WHERE id = $1;

-- name: MarkOutboxDead :exec
UPDATE outbox SET status = 'dead', last_error = $2 WHERE id = $1;

-- ── Analytics (org-scoped) ─────────────────────────────────────────
-- Nothing calls these yet. Vendors sell in different currencies: add GROUP BY currency before showing a sum.

-- name: AnalyticsSummary :one
SELECT
    COALESCE(sum(vo.total_cents) FILTER (WHERE vo.status <> 'cancelled'), 0)::bigint AS gross_cents,
    count(*) FILTER (WHERE vo.status <> 'cancelled')::int                            AS order_count,
    count(*) FILTER (WHERE vo.status = 'collected')::int                             AS collected_count,
    count(*) FILTER (WHERE vo.status = 'pending')::int                               AS pending_count,
    count(DISTINCT o.coupon_code) FILTER (WHERE o.coupon_code IS NOT NULL)::int      AS distinct_coupons,
    count(*) FILTER (WHERE o.coupon_code IS NOT NULL AND vo.status <> 'cancelled')::int AS coupon_orders
FROM vendor_orders vo
JOIN orders o ON o.id = vo.order_id
JOIN vendors v ON v.id = vo.vendor_id
WHERE v.org_id = @org_id AND vo.created_at >= @since;

-- name: AnalyticsCatalog :one
SELECT
    (SELECT count(*) FROM vendors v WHERE v.org_id = @org_id AND v.active)::int AS active_vendors,
    (SELECT count(*) FROM products p JOIN vendors v ON v.id = p.vendor_id
      WHERE v.org_id = @org_id AND p.status = 'active')::int AS live_products;

-- name: AnalyticsWeeklyRevenue :many
SELECT date_trunc('week', vo.created_at)::timestamptz AS week_start,
       sum(vo.total_cents)::bigint AS revenue_cents
FROM vendor_orders vo
JOIN vendors v ON v.id = vo.vendor_id
WHERE v.org_id = @org_id AND vo.created_at >= @since AND vo.status <> 'cancelled'
GROUP BY 1
ORDER BY 1;

-- name: AnalyticsSalesByCategory :many
-- Attributes each line to the product's top-level category.
SELECT COALESCE(top.name, 'Uncategorized')::text AS category, sum(oi.line_total_cents)::bigint AS revenue_cents
FROM order_items oi
JOIN vendor_orders vo ON vo.id = oi.vendor_order_id
JOIN vendors v ON v.id = vo.vendor_id
LEFT JOIN LATERAL (
    SELECT COALESCE(parent.name, c.name) AS name
    FROM product_categories pc
    JOIN categories c ON c.id = pc.category_id
    LEFT JOIN categories parent ON parent.id = c.parent_id
    WHERE pc.product_id = oi.product_id
    ORDER BY c.parent_id NULLS FIRST
    LIMIT 1) top ON true
WHERE v.org_id = @org_id AND vo.created_at >= @since AND vo.status <> 'cancelled'
GROUP BY 1
ORDER BY 2 DESC;
