-- Platform user directory (super admins only).

-- name: ListPlatformUsers :many
-- kind: '' (everyone), 'admin' (super admins and org members), 'customer' (neither), 'super_admin'.
SELECT u.id, u.email, u.name, u.is_super_admin, u.created_at,
       (u.password_hash IS NOT NULL)::bool AS has_password,
       (u.locked_until IS NOT NULL AND u.locked_until > now())::bool AS locked,
       COALESCE((SELECT string_agg(o.name || ' (' || m.role || ')', ', ' ORDER BY o.name)
                 FROM org_memberships m JOIN organizations o ON o.id = m.org_id
                 WHERE m.user_id = u.id), '')::text AS org_names,
       COALESCE((SELECT string_agg(v.name, ', ' ORDER BY v.name)
                 FROM org_memberships m JOIN vendors v ON v.org_id = m.org_id
                 WHERE m.user_id = u.id), '')::text AS vendor_names
FROM users u
WHERE (sqlc.narg(q)::text IS NULL OR u.email::text ILIKE '%' || sqlc.narg(q) || '%' OR u.name ILIKE '%' || sqlc.narg(q) || '%')
  AND CASE @kind::text
        WHEN 'admin' THEN u.is_super_admin OR EXISTS (SELECT 1 FROM org_memberships m WHERE m.user_id = u.id)
        WHEN 'customer' THEN NOT u.is_super_admin AND NOT EXISTS (SELECT 1 FROM org_memberships m WHERE m.user_id = u.id)
        WHEN 'super_admin' THEN u.is_super_admin
        ELSE true
      END
ORDER BY
  CASE WHEN @sort::text = 'email'       THEN u.email::text END ASC,
  CASE WHEN @sort::text = '-email'      THEN u.email::text END DESC,
  CASE WHEN @sort::text = 'name'        THEN u.name END ASC,
  CASE WHEN @sort::text = '-name'       THEN u.name END DESC,
  CASE WHEN @sort::text = 'created_at'  THEN u.created_at END ASC,
  CASE WHEN @sort::text = '-created_at' THEN u.created_at END DESC,
  u.email::text, u.id
LIMIT @lim OFFSET @off;

-- name: CountPlatformUsers :one
SELECT count(*) FROM users u
WHERE (sqlc.narg(q)::text IS NULL OR u.email::text ILIKE '%' || sqlc.narg(q) || '%' OR u.name ILIKE '%' || sqlc.narg(q) || '%')
  AND CASE @kind::text
        WHEN 'admin' THEN u.is_super_admin OR EXISTS (SELECT 1 FROM org_memberships m WHERE m.user_id = u.id)
        WHEN 'customer' THEN NOT u.is_super_admin AND NOT EXISTS (SELECT 1 FROM org_memberships m WHERE m.user_id = u.id)
        WHEN 'super_admin' THEN u.is_super_admin
        ELSE true
      END;

-- name: UpdateUserProfile :one
-- Fails with a unique violation when the email belongs to another account.
UPDATE users SET name = @name, email = @email WHERE id = @id RETURNING *;
