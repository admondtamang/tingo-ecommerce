-- +goose Up
-- Indexes for the admin and store lists: trigram indexes make ILIKE '%q%'
-- searches use an index, btree indexes match each list's filters and sort.
-- On a large live database, create these CONCURRENTLY by hand first (see DEPLOY.md).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX products_title_trgm ON products USING gin (title gin_trgm_ops);
CREATE INDEX vendors_name_trgm ON vendors USING gin (name gin_trgm_ops);
CREATE INDEX orders_number_trgm ON orders USING gin (number gin_trgm_ops);
CREATE INDEX orders_customer_name_trgm ON orders USING gin (customer_name gin_trgm_ops);
CREATE INDEX orders_email_trgm ON orders USING gin ((email::text) gin_trgm_ops);
CREATE INDEX users_email_trgm ON users USING gin ((email::text) gin_trgm_ops);
CREATE INDEX users_name_trgm ON users USING gin (name gin_trgm_ops);
CREATE INDEX coupons_code_trgm ON coupons USING gin ((code::text) gin_trgm_ops);

-- Vendor order lists: by vendor, optionally by status, newest first.
DROP INDEX vendor_orders_vendor_idx;
CREATE INDEX vendor_orders_vendor_idx ON vendor_orders (vendor_id, created_at DESC, id DESC);
CREATE INDEX vendor_orders_vendor_status_idx ON vendor_orders (vendor_id, status, created_at DESC, id DESC);
CREATE INDEX vendor_orders_created_idx ON vendor_orders (created_at DESC, id DESC);
-- Admin product lists: by vendor, last edited first; the store: newest active first.
CREATE INDEX products_vendor_updated_idx ON products (vendor_id, updated_at DESC, id DESC);
CREATE INDEX products_active_created_idx ON products (created_at DESC, id DESC) WHERE status = 'active';
-- Audit feed filters.
CREATE INDEX admin_audit_actor_idx ON admin_audit (actor_id, created_at DESC);

-- +goose Down
DROP INDEX admin_audit_actor_idx;
DROP INDEX products_active_created_idx;
DROP INDEX products_vendor_updated_idx;
DROP INDEX vendor_orders_created_idx;
DROP INDEX vendor_orders_vendor_status_idx;
DROP INDEX vendor_orders_vendor_idx;
CREATE INDEX vendor_orders_vendor_idx ON vendor_orders (vendor_id, created_at DESC);
DROP INDEX coupons_code_trgm;
DROP INDEX users_name_trgm;
DROP INDEX users_email_trgm;
DROP INDEX orders_email_trgm;
DROP INDEX orders_customer_name_trgm;
DROP INDEX orders_number_trgm;
DROP INDEX vendors_name_trgm;
DROP INDEX products_title_trgm;
