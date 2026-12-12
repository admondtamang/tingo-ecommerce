-- name: GetUserByID :one
SELECT * FROM users WHERE id = $1;

-- name: GetUserByEmail :one
SELECT * FROM users WHERE email = $1;

-- name: CreateUser :one
-- Self sign-up (customers). Fails on a duplicate email (unique violation).
INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
RETURNING *;

-- name: EnsureUserByEmail :one
-- Invitations: returns the existing user or creates one without a password.
INSERT INTO users (email, name) VALUES ($1, $2)
ON CONFLICT (email) DO UPDATE SET name = CASE WHEN users.name = '' THEN EXCLUDED.name ELSE users.name END
RETURNING *;

-- name: SetUserPassword :exec
UPDATE users SET password_hash = $2, failed_logins = 0, locked_until = NULL WHERE id = $1;

-- name: UpdateUserName :one
UPDATE users SET name = $2 WHERE id = $1 RETURNING *;

-- name: RecordFailedLogin :one
-- After @max_failures wrong passwords in a row the account is locked until @lock_until.
UPDATE users SET
    failed_logins = failed_logins + 1,
    locked_until  = CASE WHEN failed_logins + 1 >= @max_failures::int THEN @lock_until::timestamptz ELSE locked_until END
WHERE id = @id
RETURNING failed_logins, locked_until;

-- name: ResetFailedLogins :exec
UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1 AND (failed_logins <> 0 OR locked_until IS NOT NULL);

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

-- name: ListDevLoginUsers :many
-- Dev-only login picker: everyone who can reach the admin (super admins and org members).
SELECT u.id, u.email, u.name, u.is_super_admin,
       COALESCE((SELECT string_agg(o.name, ', ' ORDER BY o.name)
                 FROM org_memberships m JOIN organizations o ON o.id = m.org_id
                 WHERE m.user_id = u.id), '')::text AS org_names
FROM users u
WHERE u.is_super_admin OR EXISTS (SELECT 1 FROM org_memberships m WHERE m.user_id = u.id)
ORDER BY u.is_super_admin DESC, u.email;

-- ── Sessions ───────────────────────────────────────────────────────

-- name: CreateSession :exec
INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3);

-- name: GetSessionUser :one
-- The signed-in user for a session token, if the session is still valid.
SELECT sqlc.embed(u), s.expires_at AS session_expires_at,
       s.acting_vendor_id, s.acting_started_at
FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE s.token_hash = $1 AND s.expires_at > now();

-- name: ExtendSession :exec
UPDATE sessions SET expires_at = $2 WHERE token_hash = $1;

-- name: SetSessionActing :exec
UPDATE sessions SET acting_vendor_id = @vendor_id, acting_started_at = @started_at WHERE token_hash = @token_hash;

-- name: ClearSessionActing :exec
UPDATE sessions SET acting_vendor_id = NULL, acting_started_at = NULL WHERE token_hash = $1;

-- name: DeleteSession :exec
DELETE FROM sessions WHERE token_hash = $1;

-- name: DeleteUserSessions :exec
-- Signs a user out everywhere, except the session @keep (may be empty).
DELETE FROM sessions WHERE user_id = @user_id AND token_hash <> @keep::bytea;

-- name: DeleteExpiredSessions :execrows
DELETE FROM sessions WHERE expires_at < now();

-- ── Password tokens ────────────────────────────────────────────────

-- name: CreatePasswordToken :exec
INSERT INTO password_tokens (token_hash, user_id, purpose, expires_at) VALUES ($1, $2, $3, $4);

-- name: UsePasswordToken :one
-- Single use: the conditional UPDATE lets exactly one caller have it.
UPDATE password_tokens SET used_at = now()
WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
RETURNING user_id, purpose;

-- name: RevokePasswordTokens :exec
UPDATE password_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL;

-- name: DeleteStalePasswordTokens :execrows
DELETE FROM password_tokens WHERE expires_at < now() - interval '7 days';

-- name: SetSuperAdmin :exec
UPDATE users SET is_super_admin = true WHERE id = $1;
