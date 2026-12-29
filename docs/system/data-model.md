# Data model

Schema: `backend/db/migrations` (goose). Queries: `backend/db/queries` (sqlc). Migrations so far: 00001–00014.

```mermaid
erDiagram
    organizations ||--o{ org_memberships : has
    users ||--o{ org_memberships : "member of"
    organizations ||--o{ vendors : owns
    vendors ||--o{ products : sells
    products ||--o{ product_images : "gallery"
    products ||--|{ product_variants : "sizes (sku, stock)"
    product_images |o--o{ product_variants : "variant image"
    products }o--o{ categories : "product_categories"
    categories |o--o{ categories : parent
    users |o--o| carts : "account cart"
    carts ||--o{ cart_items : holds
    product_variants ||--o{ cart_items : ""
    coupons |o--o{ carts : applied
    users |o--o{ orders : placed
    orders ||--|{ vendor_orders : "split per vendor"
    vendors ||--o{ vendor_orders : fulfils
    vendor_orders ||--|{ order_items : contains
    vendor_orders ||--o{ order_events : history
    users |o--o{ order_events : actor
    users ||--o{ sessions : ""
    vendors |o--o{ sessions : "acting as"
    users ||--o{ password_tokens : ""
    users ||--o{ admin_audit : actor
    users |o--o{ addresses : "address book"
    vendors |o--o{ addresses : owns
    vendors |o--o| addresses : "ship_from_address_id"
    api_clients |o--o{ carts : "made on (/v1)"
    api_clients |o--o{ orders : "placed on (/v1)"
    shipping_settings {
        int standard_weight_g
        int standard_length_mm
        int standard_width_mm
        int standard_height_mm
    }
    shipping_carriers {
        text carrier PK "ups"
        text environment "test | production"
        bytea credentials "encrypted"
    }
```

## Tables

| Table | Purpose | Rules worth knowing |
|---|---|---|
| `users` | Customers and admins | `is_super_admin`; argon2id `password_hash`; `failed_logins`/`locked_until` for lockout |
| `organizations` | A business; owns vendors | Created by super admins only |
| `org_memberships` | User ↔ org with `role` | `owner` or `staff`; the last owner can't be removed |
| `vendors` | A shop (storefront page `/vendors/:slug`) | `commission_bps` 0–10000, `dispatch_sla`, `cod_enabled`, `active`, `notification_email`, `location` (free text), description/logo/banner, `ship_from_address_id`, `cod_fee_cents` (0–100000, per order), `outside_valley_fee_cents` (same range; NULL = one fee everywhere, set = `cod_fee_cents` is the fee inside Kathmandu Valley), `shipping_carrier` (`ups`; NULL = the vendor delivers itself); `theme`, `photos` (look of its own site); `currency` USD/NPR: what it sells in. CHECKs: UPS only with USD, an outside fee only with NPR |
| `products` | Belongs to one vendor | `status` draft/active/archived; `price_cents`, `compare_at_cents`; `currency` USD/NPR: what the price was typed in; `cod_eligible`; `updated_at` = optimistic lock; optional `weight_g`, `length_mm`/`width_mm`/`height_mm` (all three or none), display units `weight_unit` oz/kg and `dim_unit` mm/cm, `free_shipping` |
| `product_images` | Product gallery images (S3/MinIO) | `url`, `s3_key` for deletion, `position` (0 = primary → `products.image_url`); CASCADE on product delete |
| `product_variants` | Sizes | `stock >= 0`; SKU; optional `image_id` FK to `product_images` (SET NULL on delete) |
| `categories` | Two-level tree | `parent_id` |
| `coupons` | Platform-wide | percent (≤100) or fixed cents; `min_subtotal_cents` (both amounts are in USD), `max_uses`, `used_count <= max_uses`, `expires_at` |
| `carts` | Guest (`token_hash`) or account (`user_id`) | `customer` jsonb = contact, structured address, billing, save_address, note; `shipping_method` cod/ups/null; `delivery_area` inside_valley/outside_valley/null (not picked); `shipping_rates` jsonb = cached UPS quote (not cart state, no version bump); `version` bumps on every change; `api_client_id` = the website it was made on (NULL: TINGO) |
| `cart_items` | Variant + quantity | quantity > 0 (max 99 per line in code) |
| `orders` | One per checkout | `number` TG-n; `email` or `phone` required; `shipping_address`, `billing_address` jsonb snapshots; `payment_method = 'cod'`; `shipping_method` cod/ups; `delivery_area` inside_valley/outside_valley, NULL when the fee did not depend on it; `total = subtotal - discount + shipping`; `currency` USD/NPR, copied from the cart; `site` = the site it was placed on (empty = `STORE_URL`); guest `access_key_hash`; `api_client_id` = the website it was placed on (NULL: TINGO); `cart_token_hash` unique, `/v1` only: finds the order when a checkout is sent again |
| `vendor_orders` | Order's share per vendor | `status` pending/out_for_delivery/collected/cancelled; subtotal, discount share, `shipping_cents`, `shipping_detail` jsonb (method, service), total = subtotal − discount + shipping, commission (products only); `tracking_carrier` + `tracking_number` (both or neither), `tracking` jsonb = the carrier's last answer, `tracking_next_check_at` (NULL = don't ask) |
| `order_items` | Price/title snapshot per line | survives product edits/deletes (`product_id`, `variant_id` nullable) |
| `order_events` | What people did to a package: `kind` status/tracking/note, `was` → `value` | insert-only; `actor_id` plus a copy of the name (`actor_name`, `by_admin`) that survives the user |
| `sessions` | Sign-in sessions | only the token's SHA-256; `acting_vendor_id` for masquerade |
| `password_tokens` | Reset / invite links | hashed, single use, expiry |
| `outbox` | Emails, sent ones included (the order history reads them; nothing prunes it) | status, attempts, `run_at` backoff; index on `payload->>'order_id'` |
| `addresses` | Structured addresses ([addresses.md](addresses.md)) | `user_id` or `vendor_id` (at most one); one default per user; ISO country; lat/lng both or neither |
| `shipping_settings` | One row: the standard package for products without weight or size | Super admin edits it; seeded 454 g, 300×250×100 mm |
| `shipping_carriers` | One row per delivery company that is set up; UPS is the only one the server can talk to | `carrier` (`ups`), `environment` test/production, `credentials` = JSON encrypted with `SETTINGS_KEY` (AES-256-GCM), its fields depend on the carrier. No row = off. Another company is a new row, never a new column. It does need one small migration: the CHECKs on `carts.shipping_method` and `orders.shipping_method` allow only `cod` and `ups` |
| `api_clients` | Other websites that sell through `/v1` | `key` is public and unique; `origins` = addresses browsers may call from; `order_url` with `{number}` or empty; `email_customer`, `email_vendor`, `active`. Never deleted: orders point at it |
| `admin_audit` | Every non-GET by a super admin | actor, acting vendor, route, status |

## Invariants
- `vendors.ups_enabled` still exists but nothing reads it: a trigger (`vendors_sync_carrier`) copies `shipping_carrier` to it, so the
  version before plan T keeps working after a rollback. Migration 00020 drops both.
- Snapshots: orders copy addresses, prices, titles and the currency; later edits never change a placed order.
- Amounts (`*_cents`) are minor units: cents for USD, paisa for NPR. Whose currency: `products.currency` for a product's
  price, `vendors.currency` for the delivery fee, `orders.currency` for everything in an order.
- An active product has `products.currency = vendors.currency`. Switching the vendor sets its active products to draft and
  leaves their price and currency alone; only a product save (create, update) can make one active, and it writes the vendor's
  currency while holding a share lock on the vendor row. The cart treats a product that breaks this as unavailable.
- Discount is split across vendors by largest remainder, so vendor shares sum exactly to the order discount.
- Indexes for lists and `pg_trgm` search: migration 00006 (see [lists.md](lists.md)).

Verified against: branch `r-vendor-carrier`, 2026-12-29 (plan T: carrier setting); `s-shop-api` (plan S: shop API); the rest `r-order-history` (plan R), same day
