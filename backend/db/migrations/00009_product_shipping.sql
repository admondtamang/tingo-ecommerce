-- +goose Up
-- Product shipping details (plan I, step I2). Stored in grams and millimetres;
-- weight_unit / dim_unit only remember what the vendor typed in, for display.
-- All optional: a product without them ships as the platform's standard package.
ALTER TABLE products
    ADD COLUMN weight_g      integer CHECK (weight_g > 0),
    ADD COLUMN length_mm     integer CHECK (length_mm > 0),
    ADD COLUMN width_mm      integer CHECK (width_mm > 0),
    ADD COLUMN height_mm     integer CHECK (height_mm > 0),
    ADD COLUMN weight_unit   text NOT NULL DEFAULT 'oz' CHECK (weight_unit IN ('oz', 'kg')),
    ADD COLUMN dim_unit      text NOT NULL DEFAULT 'mm' CHECK (dim_unit IN ('mm', 'cm')),
    ADD COLUMN free_shipping boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT products_dims_all_or_none
        CHECK (num_nulls(length_mm, width_mm, height_mm) IN (0, 3));

-- +goose Down
ALTER TABLE products
    DROP CONSTRAINT products_dims_all_or_none,
    DROP COLUMN free_shipping,
    DROP COLUMN dim_unit,
    DROP COLUMN weight_unit,
    DROP COLUMN height_mm,
    DROP COLUMN width_mm,
    DROP COLUMN length_mm,
    DROP COLUMN weight_g;
