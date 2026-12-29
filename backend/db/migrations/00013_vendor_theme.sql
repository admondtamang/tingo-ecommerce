-- +goose Up
-- The look of a vendor's own site (plan N). Each value has its components in web/.
-- photos: image paths or links for themes that show them, in order.
ALTER TABLE vendors
    ADD COLUMN theme  text NOT NULL DEFAULT 'classic' CHECK (theme IN ('classic', 'gallery')),
    ADD COLUMN photos text[] NOT NULL DEFAULT '{}' CHECK (cardinality(photos) <= 6);

-- +goose Down
ALTER TABLE vendors DROP COLUMN photos, DROP COLUMN theme;
