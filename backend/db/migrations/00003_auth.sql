-- +goose Up
-- Built-in email + password auth (replaces the never-used OIDC subject).

ALTER TABLE users
    DROP COLUMN auth_subject,
    ADD COLUMN password_hash  text,                 -- argon2id (PHC string); NULL => cannot sign in yet (invited)
    ADD COLUMN failed_logins  integer NOT NULL DEFAULT 0,
    ADD COLUMN locked_until   timestamptz;          -- set after too many wrong passwords

-- Server-side sessions. The cookie holds a random token; only its SHA-256 is
-- stored, so a database leak does not expose live sessions.
CREATE TABLE sessions (
    token_hash   bytea PRIMARY KEY,
    user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at   timestamptz NOT NULL DEFAULT now(),
    expires_at   timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

-- One-time links to set a password: "reset" (forgot password) and "invite"
-- (added to an organization). Hash only; single use via a conditional UPDATE.
CREATE TABLE password_tokens (
    token_hash  bytea PRIMARY KEY,
    user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    purpose     text NOT NULL CHECK (purpose IN ('reset', 'invite')),
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX password_tokens_user_idx ON password_tokens (user_id);
CREATE INDEX password_tokens_expires_idx ON password_tokens (expires_at);

-- +goose Down
DROP TABLE password_tokens, sessions;
ALTER TABLE users
    DROP COLUMN password_hash,
    DROP COLUMN failed_logins,
    DROP COLUMN locked_until,
    ADD COLUMN auth_subject text UNIQUE;
