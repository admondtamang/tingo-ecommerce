-- +goose Up
-- The one currency a vendor sells in, and the one each order was placed in (plan O).
-- Both have 100 minor units, so *_cents columns keep their meaning. UPS quotes are in USD.
ALTER TABLE vendors
    ADD COLUMN currency text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'NPR')),
    ADD CONSTRAINT vendors_ups_usd CHECK (currency = 'USD' OR NOT ups_enabled);
ALTER TABLE orders ADD COLUMN currency text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'NPR'));
-- What the price was typed in: a product hidden by a vendor's switch keeps its old price and currency.
ALTER TABLE products ADD COLUMN currency text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'NPR'));

-- +goose Down
-- Safe only while nothing was sold in NPR: those amounts would read as dollars.
ALTER TABLE products DROP COLUMN currency;
ALTER TABLE orders DROP COLUMN currency;
ALTER TABLE vendors DROP COLUMN currency;
