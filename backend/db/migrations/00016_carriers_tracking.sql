-- Plan Q: delivery companies (UPS today) set up by a super admin, and a tracking number per package.
-- Nothing here is named after a company: another one is a new row, not a new column.

-- +goose Up
CREATE TABLE shipping_carriers (
    carrier     text PRIMARY KEY,     -- 'ups'; the server knows which ones it can talk to
    environment text NOT NULL CHECK (environment IN ('test', 'production')),
    credentials bytea NOT NULL,       -- JSON, its fields depend on the carrier; AES-256-GCM with SETTINGS_KEY
    updated_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE vendor_orders
    ADD COLUMN tracking_carrier       text,
    ADD COLUMN tracking_number        text,
    ADD COLUMN tracking               jsonb,       -- the carrier's last answer (shipping.Scan)
    ADD COLUMN tracking_next_check_at timestamptz, -- NULL: don't ask the carrier
    ADD CONSTRAINT vendor_orders_tracking_pair CHECK ((tracking_carrier IS NULL) = (tracking_number IS NULL));

-- +goose Down
ALTER TABLE vendor_orders
    DROP CONSTRAINT vendor_orders_tracking_pair,
    DROP COLUMN tracking_next_check_at,
    DROP COLUMN tracking,
    DROP COLUMN tracking_number,
    DROP COLUMN tracking_carrier;
DROP TABLE shipping_carriers;
