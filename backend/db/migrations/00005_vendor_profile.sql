-- +goose Up
-- Vendor page on the storefront (/vendors/:slug): a short description, a logo
-- and a banner. Images are site paths or https links for now (uploads later).
ALTER TABLE vendors
    ADD COLUMN description  text NOT NULL DEFAULT '',
    ADD COLUMN logo_url     text NOT NULL DEFAULT '',
    ADD COLUMN banner_url   text NOT NULL DEFAULT '';

-- +goose Down
ALTER TABLE vendors
    DROP COLUMN banner_url,
    DROP COLUMN logo_url,
    DROP COLUMN description;
