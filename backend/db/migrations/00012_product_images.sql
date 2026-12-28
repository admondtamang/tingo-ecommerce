-- +goose Up
CREATE TABLE product_images (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    url        text NOT NULL,
    s3_key     text NOT NULL,
    position   integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_images_product_idx ON product_images (product_id, position);

ALTER TABLE product_variants ADD COLUMN image_id uuid REFERENCES product_images (id) ON DELETE SET NULL;

-- +goose Down
ALTER TABLE product_variants DROP COLUMN IF EXISTS image_id;
DROP TABLE IF EXISTS product_images;
