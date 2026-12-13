-- +goose Up
-- Structured addresses for customers (address book), vendors (ship-from) and
-- other places (neither owner set). Orders keep their own JSON snapshots, so
-- editing an address never changes a placed order. See docs/plans/I-shipping.md.
CREATE TABLE addresses (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id            uuid REFERENCES users (id) ON DELETE CASCADE,
    vendor_id          uuid REFERENCES vendors (id) ON DELETE CASCADE,
    label              text NOT NULL DEFAULT '',
    name               text NOT NULL DEFAULT '',
    phone              text NOT NULL DEFAULT '',
    line1              text NOT NULL,
    line2              text NOT NULL DEFAULT '',
    dependent_locality text NOT NULL DEFAULT '',
    city               text NOT NULL,
    state              text NOT NULL DEFAULT '',
    state_code         text NOT NULL DEFAULT '',
    postal_code        text NOT NULL DEFAULT '',
    country_code       char(2) NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
    lat                double precision CHECK (lat BETWEEN -90 AND 90),
    lng                double precision CHECK (lng BETWEEN -180 AND 180),
    place_id           text NOT NULL DEFAULT '',
    provider           text NOT NULL DEFAULT 'manual' CHECK (provider IN ('manual', 'photon')),
    formatted          text NOT NULL DEFAULT '',
    is_default         boolean NOT NULL DEFAULT false,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    CHECK (num_nonnulls(user_id, vendor_id) <= 1),
    CHECK ((lat IS NULL) = (lng IS NULL))
);
CREATE INDEX addresses_user_idx ON addresses (user_id, created_at) WHERE user_id IS NOT NULL;
CREATE INDEX addresses_vendor_idx ON addresses (vendor_id) WHERE vendor_id IS NOT NULL;
CREATE UNIQUE INDEX addresses_one_default_per_user ON addresses (user_id) WHERE is_default AND user_id IS NOT NULL;

ALTER TABLE vendors ADD COLUMN ship_from_address_id uuid REFERENCES addresses (id) ON DELETE SET NULL;

-- +goose Down
ALTER TABLE vendors DROP COLUMN ship_from_address_id;
DROP TABLE addresses;
