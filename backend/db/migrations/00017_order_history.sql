-- Plan R: what happened to a package and who did it, the site an order was placed on, and lookups by customer and by order.

-- +goose Up
CREATE TABLE order_events (
    id              bigserial PRIMARY KEY,
    vendor_order_id uuid NOT NULL REFERENCES vendor_orders (id) ON DELETE CASCADE,
    kind            text NOT NULL CHECK (kind IN ('status', 'tracking', 'note')),
    was             text NOT NULL DEFAULT '', -- status or tracking number before; '' = none
    value           text NOT NULL DEFAULT '', -- status or number after, or the note
    actor_id        uuid REFERENCES users (id) ON DELETE SET NULL,
    actor_name      text NOT NULL,            -- copy: survives a deleted account
    by_admin        boolean NOT NULL,         -- a super admin, also while acting as the vendor
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_events_vendor_order_idx ON order_events (vendor_order_id, id);

-- Where the order's emails link to; '' = STORE_URL. Until now only the confirmation's payload had it.
ALTER TABLE orders ADD COLUMN site text NOT NULL DEFAULT '';
UPDATE orders o SET site = x.payload->>'site' FROM outbox x
WHERE x.topic = 'email.order_confirmation' AND x.payload->>'order_id' = o.id::text AND x.payload->>'site' <> '';

CREATE INDEX outbox_order_idx ON outbox ((payload->>'order_id'));
-- The same customer: same email, or same last 10 digits of the phone.
CREATE INDEX orders_email_idx ON orders (email);
CREATE INDEX orders_phone_idx ON orders ((right(regexp_replace(phone, '\D', '', 'g'), 10)));

-- +goose Down
DROP INDEX orders_phone_idx;
DROP INDEX orders_email_idx;
DROP INDEX outbox_order_idx;
ALTER TABLE orders DROP COLUMN site;
DROP TABLE order_events;
