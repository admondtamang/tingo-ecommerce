-- name: GetUserByID :one
SELECT * FROM users WHERE id = $1;

-- name: GetUserBySubject :one
SELECT * FROM users WHERE auth_subject = $1;

-- name: LinkUserSubjectByEmail :one
-- Links a pre-invited (email only) user to their identity-provider subject.
UPDATE users SET auth_subject = $2, name = CASE WHEN name = '' THEN $3 ELSE name END
WHERE email = $1 AND auth_subject IS NULL
RETURNING *;

-- name: CreateUser :one
INSERT INTO users (auth_subject, email, name, is_super_admin)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: EnsureUserByEmail :one
-- Used by invitations: returns the existing user or creates an unlinked one.
INSERT INTO users (email, name) VALUES ($1, $2)
ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
RETURNING *;

-- name: PromoteSuperAdmins :exec
UPDATE users SET is_super_admin = true WHERE email = ANY(@emails::citext[]);

-- name: ListMembershipsForUser :many
SELECT m.org_id, m.role, o.name AS org_name, o.slug AS org_slug
FROM org_memberships m
JOIN organizations o ON o.id = m.org_id
WHERE m.user_id = $1
ORDER BY o.name;

-- name: GetMembership :one
SELECT * FROM org_memberships WHERE org_id = $1 AND user_id = $2;

-- name: GetOrganization :one
SELECT * FROM organizations WHERE id = $1;

-- name: GetUserByEmail :one
SELECT * FROM users WHERE email = $1;

-- name: ListDevLoginUsers :many
-- Dev-only login picker: everyone who can reach the admin (super admins and org members).
SELECT u.id, u.email, u.name, u.is_super_admin,
       COALESCE((SELECT string_agg(o.name, ', ' ORDER BY o.name)
                 FROM org_memberships m JOIN organizations o ON o.id = m.org_id
                 WHERE m.user_id = u.id), '')::text AS org_names
FROM users u
WHERE u.is_super_admin OR EXISTS (SELECT 1 FROM org_memberships m WHERE m.user_id = u.id)
ORDER BY u.is_super_admin DESC, u.email;
