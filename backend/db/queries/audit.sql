-- Super-admin masquerade audit log (insert-only).

-- name: InsertAudit :exec
INSERT INTO admin_audit (actor_id, actor_email, acting_vendor_id, action, method, path, route, status)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8);

-- name: ListAudit :many
-- Newest first, optionally for one vendor.
SELECT a.id, a.actor_email, a.acting_vendor_id, COALESCE(v.name, '') AS vendor_name,
       a.action, a.method, a.path, a.route, a.status, a.created_at
FROM admin_audit a
LEFT JOIN vendors v ON v.id = a.acting_vendor_id
WHERE sqlc.narg(vendor_id)::uuid IS NULL OR a.acting_vendor_id = sqlc.narg(vendor_id)
ORDER BY a.created_at DESC, a.id DESC
LIMIT 200;
