-- +goose Up
-- Vendor shipping settings and the platform's standard package (plan I, step I3).
ALTER TABLE vendors
    ADD COLUMN cod_fee_cents bigint NOT NULL DEFAULT 0 CHECK (cod_fee_cents BETWEEN 0 AND 100000),
    ADD COLUMN ups_enabled   boolean NOT NULL DEFAULT false;

-- One row: the package used for products without weight or size.
CREATE TABLE shipping_settings (
    id                 boolean PRIMARY KEY DEFAULT true CHECK (id),
    standard_weight_g  integer NOT NULL CHECK (standard_weight_g > 0),
    standard_length_mm integer NOT NULL CHECK (standard_length_mm > 0),
    standard_width_mm  integer NOT NULL CHECK (standard_width_mm > 0),
    standard_height_mm integer NOT NULL CHECK (standard_height_mm > 0),
    updated_at         timestamptz NOT NULL DEFAULT now()
);
INSERT INTO shipping_settings (standard_weight_g, standard_length_mm, standard_width_mm, standard_height_mm)
VALUES (454, 300, 250, 100); -- 16 oz, 30 × 25 × 10 cm

-- +goose Down
DROP TABLE shipping_settings;
ALTER TABLE vendors DROP COLUMN ups_enabled, DROP COLUMN cod_fee_cents;
