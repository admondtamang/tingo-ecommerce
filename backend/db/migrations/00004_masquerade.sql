-- +goose Up
-- Super-admin masquerade: a session can act as one vendor (owner rights in it)
-- for at most two hours. The state lives on the server session, never in the browser.
ALTER TABLE sessions
    ADD COLUMN acting_vendor_id   uuid REFERENCES vendors (id) ON DELETE SET NULL,
    ADD COLUMN acting_started_at  timestamptz,
    ADD CONSTRAINT sessions_acting_pair CHECK ((acting_vendor_id IS NULL) = (acting_started_at IS NULL));

-- What super admins did while acting as a vendor: start, exit, and every
-- change request (method, route, status). Rows are only ever inserted.
CREATE TABLE admin_audit (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_id          uuid REFERENCES users (id) ON DELETE SET NULL,
    actor_email       text NOT NULL,                      -- kept if the user is deleted
    acting_vendor_id  uuid REFERENCES vendors (id) ON DELETE SET NULL,
    action            text NOT NULL CHECK (action IN ('act.start', 'act.exit', 'request')),
    method            text NOT NULL DEFAULT '',
    path              text NOT NULL DEFAULT '',
    route             text NOT NULL DEFAULT '',
    status            integer NOT NULL DEFAULT 0,
    created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_created_idx ON admin_audit (created_at DESC);
CREATE INDEX admin_audit_vendor_idx ON admin_audit (acting_vendor_id, created_at DESC);

-- +goose Down
DROP TABLE admin_audit;
ALTER TABLE sessions
    DROP CONSTRAINT sessions_acting_pair,
    DROP COLUMN acting_started_at,
    DROP COLUMN acting_vendor_id;
