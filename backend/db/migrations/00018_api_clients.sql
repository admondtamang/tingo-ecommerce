-- Plan S: other websites that sell through /v1. Set up by a super admin.

-- +goose Up
CREATE TABLE api_clients (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name           text NOT NULL,
    key            text NOT NULL UNIQUE,             -- public: it names the website, it is no password
    origins        text[] NOT NULL DEFAULT '{}',     -- where browsers may call from: https://shop.example
    order_url      text NOT NULL DEFAULT '',         -- https://shop.example/orders/{number}; '' = no link in the email
    email_customer boolean NOT NULL DEFAULT true,    -- confirmation, package on its way or cancelled
    email_vendor   boolean NOT NULL DEFAULT true,    -- new-order alert
    active         boolean NOT NULL DEFAULT true,
    created_at     timestamptz NOT NULL DEFAULT now()
);

-- NULL: TINGO's own pages.
ALTER TABLE carts ADD COLUMN api_client_id uuid REFERENCES api_clients (id);
ALTER TABLE orders
    ADD COLUMN api_client_id   uuid REFERENCES api_clients (id),
    ADD COLUMN cart_token_hash bytea UNIQUE; -- the cart it came from (/v1 only): the same checkout again finds it
CREATE INDEX orders_api_client_idx ON orders (api_client_id, created_at) WHERE api_client_id IS NOT NULL;

-- +goose Down
DROP INDEX orders_api_client_idx;
ALTER TABLE orders DROP COLUMN cart_token_hash, DROP COLUMN api_client_id;
ALTER TABLE carts DROP COLUMN api_client_id;
DROP TABLE api_clients;
