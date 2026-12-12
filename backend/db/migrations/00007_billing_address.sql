-- +goose Up
-- Billing details, separate from shipping. Checkout copies the shipping name and
-- address when the shopper keeps "same as shipping" (the default).
ALTER TABLE orders ADD COLUMN billing_address jsonb;
UPDATE orders SET billing_address = shipping_address || jsonb_build_object('name', customer_name);
ALTER TABLE orders ALTER COLUMN billing_address SET NOT NULL;

-- +goose Down
ALTER TABLE orders DROP COLUMN billing_address;
