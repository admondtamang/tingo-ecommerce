-- Super-admin audit log (insert-only).

-- name: InsertAudit :exec
INSERT INTO admin_audit (actor_id, actor_email, acting_vendor_id, action, method, path, route, status)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8);

-- name: ListAudit :many
-- Newest first, one page of a keyset feed: pass the last id seen as before_id.
SELECT a.id, a.actor_email, a.acting_vendor_id, COALESCE(v.name, '') AS vendor_name,
       a.action, a.method, a.path, a.route, a.status, a.created_at
FROM admin_audit a
LEFT JOIN vendors v ON v.id = a.acting_vendor_id
WHERE (sqlc.narg(before_id)::bigint IS NULL OR a.id < sqlc.narg(before_id))
  AND (sqlc.narg(vendor_id)::uuid IS NULL OR a.acting_vendor_id = sqlc.narg(vendor_id))
  AND (sqlc.narg(action)::text IS NULL OR a.action = sqlc.narg(action))
  AND (sqlc.narg(actor)::text IS NULL OR a.actor_email ILIKE '%' || sqlc.narg(actor) || '%')
  AND (sqlc.narg(failed)::bool IS NULL OR (a.action = 'request' AND (a.status >= 400) = sqlc.narg(failed)))
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR a.created_at >= sqlc.narg(created_from))
  AND (sqlc.narg(created_to)::timestamptz IS NULL OR a.created_at < sqlc.narg(created_to))
ORDER BY a.id DESC
LIMIT @lim;
