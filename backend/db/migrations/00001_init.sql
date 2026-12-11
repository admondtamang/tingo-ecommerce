-- +goose Up
CREATE EXTENSION IF NOT EXISTS citext;

-- ── Identity & tenancy ─────────────────────────────────────────────
-- Authentication is delegated to an OIDC provider (Clerk, Auth0, ...).
-- auth_subject is the provider's `sub`; it is NULL for users invited by
-- email who have not signed in yet (linked on first login).
CREATE TABLE users (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_subject   text UNIQUE,
    email          citext NOT NULL UNIQUE,
    name           text NOT NULL DEFAULT '',
    is_super_admin boolean NOT NULL DEFAULT false,
    created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE organizations (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name       text NOT NULL,
    slug       text NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE org_memberships (
    org_id     uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role       text NOT NULL CHECK (role IN ('owner', 'staff')),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, user_id)
);
CREATE INDEX org_memberships_user_idx ON org_memberships (user_id);

CREATE TABLE vendors (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id             uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
    name               text NOT NULL,
    slug               text NOT NULL UNIQUE,
    location           text NOT NULL DEFAULT '',
    notification_email citext,          -- NULL => no vendor email is sent
    cod_enabled        boolean NOT NULL DEFAULT true,
    commission_bps     integer NOT NULL DEFAULT 1000 CHECK (commission_bps BETWEEN 0 AND 10000),
    dispatch_sla       text NOT NULL DEFAULT '48h' CHECK (dispatch_sla IN ('24h', '48h', '3-5d')),
    active             boolean NOT NULL DEFAULT true,
    created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vendors_org_idx ON vendors (org_id);

-- ── Catalog ────────────────────────────────────────────────────────
CREATE TABLE categories (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_id  uuid REFERENCES categories (id) ON DELETE RESTRICT,
    name       text NOT NULL,
    slug       text NOT NULL UNIQUE,
    position   integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id          uuid NOT NULL REFERENCES vendors (id) ON DELETE RESTRICT,
    title              text NOT NULL,
    slug               text NOT NULL UNIQUE,
    summary            text NOT NULL DEFAULT '',
    description        text NOT NULL DEFAULT '',
    color              text NOT NULL DEFAULT '',
    image_url          text NOT NULL DEFAULT '',
    status             text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
    cod_eligible       boolean NOT NULL DEFAULT true,
    price_cents        bigint NOT NULL CHECK (price_cents >= 0),
    compare_at_cents   bigint CHECK (compare_at_cents >= 0),
    attributes         jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX products_vendor_idx ON products (vendor_id);
CREATE INDEX products_status_idx ON products (status) WHERE status = 'active';

CREATE TABLE product_categories (
    product_id  uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    category_id uuid NOT NULL REFERENCES categories (id) ON DELETE CASCADE,
    PRIMARY KEY (product_id, category_id)
);
CREATE INDEX product_categories_category_idx ON product_categories (category_id);

CREATE TABLE product_variants (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    sku        text NOT NULL UNIQUE,
    size       text NOT NULL,
    position   integer NOT NULL DEFAULT 0,
    stock      integer NOT NULL DEFAULT 0 CHECK (stock >= 0),
    UNIQUE (product_id, size)
);

-- ── Promotions (platform-wide, managed by super admins) ────────────
CREATE TABLE coupons (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code               citext NOT NULL UNIQUE,
    kind               text NOT NULL CHECK (kind IN ('percent', 'fixed')),
    -- percent: whole percent 1..100; fixed: cents
    value              bigint NOT NULL CHECK (value > 0),
    min_subtotal_cents bigint NOT NULL DEFAULT 0 CHECK (min_subtotal_cents >= 0),
    max_uses           integer CHECK (max_uses > 0),
    used_count         integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
    expires_at         timestamptz,
    active             boolean NOT NULL DEFAULT true,
    created_at         timestamptz NOT NULL DEFAULT now(),
    CHECK (kind <> 'percent' OR value <= 100),
    CHECK (max_uses IS NULL OR used_count <= max_uses)
);

-- ── Cart (server-side single source of truth) ──────────────────────
-- A cart belongs either to a signed-in user (user_id) or to a guest
-- holding an opaque Cart-Token (we store only its SHA-256).
CREATE TABLE carts (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid UNIQUE REFERENCES users (id) ON DELETE CASCADE,
    token_hash  bytea UNIQUE,
    coupon_id   uuid REFERENCES coupons (id) ON DELETE SET NULL,
    customer    jsonb NOT NULL DEFAULT '{}'::jsonb,
    version     integer NOT NULL DEFAULT 1,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    CHECK (user_id IS NOT NULL OR token_hash IS NOT NULL)
);

CREATE TABLE cart_items (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    cart_id    uuid NOT NULL REFERENCES carts (id) ON DELETE CASCADE,
    variant_id uuid NOT NULL REFERENCES product_variants (id) ON DELETE CASCADE,
    quantity   integer NOT NULL CHECK (quantity > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (cart_id, variant_id)
);

-- ── Orders ─────────────────────────────────────────────────────────
-- One customer-facing order per checkout, split into one vendor_order
-- per vendor for fulfilment. Prices are snapshotted on order_items.
CREATE SEQUENCE order_number_seq START 84292;

CREATE TABLE orders (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    number           text NOT NULL UNIQUE DEFAULT ('TG-' || nextval('order_number_seq')),
    user_id          uuid REFERENCES users (id) ON DELETE SET NULL,
    access_key_hash  bytea NOT NULL,   -- lets guests view their own order
    email            citext,
    phone            text,
    customer_name    text NOT NULL,
    shipping_address jsonb NOT NULL,
    note             text NOT NULL DEFAULT '',
    payment_method   text NOT NULL DEFAULT 'cod' CHECK (payment_method = 'cod'),
    coupon_code      citext,
    subtotal_cents   bigint NOT NULL,
    discount_cents   bigint NOT NULL,
    shipping_cents   bigint NOT NULL,
    total_cents      bigint NOT NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    CHECK (email IS NOT NULL OR phone IS NOT NULL),
    CHECK (total_cents = subtotal_cents - discount_cents + shipping_cents)
);
CREATE INDEX orders_user_idx ON orders (user_id, created_at DESC);

CREATE TABLE vendor_orders (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id         uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    vendor_id        uuid NOT NULL REFERENCES vendors (id) ON DELETE RESTRICT,
    status           text NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'out_for_delivery', 'collected', 'cancelled')),
    subtotal_cents   bigint NOT NULL,
    discount_cents   bigint NOT NULL,
    total_cents      bigint NOT NULL,
    commission_cents bigint NOT NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (order_id, vendor_id)
);
CREATE INDEX vendor_orders_vendor_idx ON vendor_orders (vendor_id, created_at DESC);
CREATE INDEX vendor_orders_status_idx ON vendor_orders (status);

CREATE TABLE order_items (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id         uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    vendor_order_id  uuid NOT NULL REFERENCES vendor_orders (id) ON DELETE CASCADE,
    product_id       uuid REFERENCES products (id) ON DELETE SET NULL,
    variant_id       uuid REFERENCES product_variants (id) ON DELETE SET NULL,
    title            text NOT NULL,
    sku              text NOT NULL,
    size             text NOT NULL,
    color            text NOT NULL,
    image_url        text NOT NULL,
    unit_price_cents bigint NOT NULL,
    quantity         integer NOT NULL CHECK (quantity > 0),
    line_total_cents bigint NOT NULL
);
CREATE INDEX order_items_order_idx ON order_items (order_id);
CREATE INDEX order_items_vendor_order_idx ON order_items (vendor_order_id);

-- ── Transactional outbox ───────────────────────────────────────────
-- Written in the same transaction as the business change; a worker
-- delivers it (SELECT ... FOR UPDATE SKIP LOCKED) with retries.
CREATE TABLE outbox (
    id          bigserial PRIMARY KEY,
    topic       text NOT NULL,
    payload     jsonb NOT NULL,
    status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'dead')),
    attempts    integer NOT NULL DEFAULT 0,
    run_at      timestamptz NOT NULL DEFAULT now(),
    last_error  text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    done_at     timestamptz
);
CREATE INDEX outbox_pending_idx ON outbox (run_at) WHERE status = 'pending';

-- +goose Down
DROP TABLE outbox, order_items, vendor_orders, orders, cart_items, carts, coupons,
    product_variants, product_categories, products, categories, vendors,
    org_memberships, organizations, users;
DROP SEQUENCE order_number_seq;
