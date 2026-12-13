-- +goose Up
-- Shipping chosen on the cart and stored on orders (plan I, step I5).
ALTER TABLE carts
    ADD COLUMN shipping_method text CHECK (shipping_method IN ('cod', 'ups')), -- NULL = not chosen (COD)
    ADD COLUMN shipping_rates  jsonb;                                         -- cached UPS quote, see cart/rates.go

ALTER TABLE orders
    ADD COLUMN shipping_method text NOT NULL DEFAULT 'cod' CHECK (shipping_method IN ('cod', 'ups'));

ALTER TABLE vendor_orders
    ADD COLUMN shipping_cents  bigint NOT NULL DEFAULT 0 CHECK (shipping_cents >= 0),
    ADD COLUMN shipping_detail jsonb NOT NULL DEFAULT '{}';

-- +goose Down
ALTER TABLE vendor_orders DROP COLUMN shipping_detail, DROP COLUMN shipping_cents;
ALTER TABLE orders DROP COLUMN shipping_method;
ALTER TABLE carts DROP COLUMN shipping_rates, DROP COLUMN shipping_method;
