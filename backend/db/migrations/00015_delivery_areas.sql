-- +goose Up
-- A rupee vendor can charge another delivery fee outside Kathmandu Valley (plan P); cod_fee_cents is then the inside fee.
ALTER TABLE vendors ADD COLUMN outside_valley_fee_cents bigint CHECK (outside_valley_fee_cents BETWEEN 0 AND 100000), -- NULL: one fee everywhere
    ADD CONSTRAINT vendors_valley_npr CHECK (currency = 'NPR' OR outside_valley_fee_cents IS NULL);
ALTER TABLE carts  ADD COLUMN delivery_area text CHECK (delivery_area IN ('inside_valley', 'outside_valley')); -- NULL: not picked
ALTER TABLE orders ADD COLUMN delivery_area text CHECK (delivery_area IN ('inside_valley', 'outside_valley')); -- NULL: no vendor used areas

-- +goose Down
ALTER TABLE orders DROP COLUMN delivery_area;
ALTER TABLE carts DROP COLUMN delivery_area;
ALTER TABLE vendors DROP COLUMN outside_valley_fee_cents;
