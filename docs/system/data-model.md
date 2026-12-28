# Data model

Schema: `backend/db/migrations` (goose). Queries: `backend/db/queries` (sqlc). Migrations so far: 00001–00012.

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
    users ||--o{ sessions : ""
    vendors |o--o{ sessions : "acting as"
    users ||--o{ password_tokens : ""
    users ||--o{ admin_audit : actor
    users |o--o{ addresses : "address book"
    vendors |o--o{ addresses : owns
    vendors |o--o| addresses : "ship_from_address_id"
    shipping_settings {
        int standard_weight_g
        int standard_length_mm
        int standard_width_mm
        int standard_height_mm
    }
```

## Tables

| Table | Purpose | Rules worth knowing |
|---|---|---|
| `users` | Customers and admins | `is_super_admin`; argon2id `password_hash`; `failed_logins`/`locked_until` for lockout |
| `organizations` | A business; owns vendors | Created by super admins only |
| `org_memberships` | User ↔ org with `role` | `owner` or `staff`; the last owner can't be removed |
| `vendors` | A shop (storefront page `/vendors/:slug`) | `commission_bps` 0–10000, `dispatch_sla`, `cod_enabled`, `active`, `notification_email`, `location` (free text), description/logo/banner, `ship_from_address_id`, `cod_fee_cents` (0–100000, per order), `ups_enabled` |
| `products` | Belongs to one vendor | `status` draft/active/archived; `price_cents`, `compare_at_cents`; `cod_eligible`; `updated_at` = optimistic lock; optional `weight_g`, `length_mm`/`width_mm`/`height_mm` (all three or none), display units `weight_unit` oz/kg and `dim_unit` mm/cm, `free_shipping` |
| `product_images` | Product gallery images (S3/MinIO) | `url`, `s3_key` for deletion, `position` (0 = primary → `products.image_url`); CASCADE on product delete |
| `product_variants` | Sizes | `stock >= 0`; SKU; optional `image_id` FK to `product_images` (SET NULL on delete) |
| `categories` | Two-level tree | `parent_id` |
| `coupons` | Platform-wide | percent (≤100) or fixed cents; `min_subtotal_cents`, `max_uses`, `used_count <= max_uses`, `expires_at` |
| `carts` | Guest (`token_hash`) or account (`user_id`) | `customer` jsonb = contact, structured address, billing, save_address, note; `shipping_method` cod/ups/null; `shipping_rates` jsonb = cached UPS quote (not cart state, no version bump); `version` bumps on every change |
| `cart_items` | Variant + quantity | quantity > 0 (max 99 per line in code) |
| `orders` | One per checkout | `number` TG-n; `email` or `phone` required; `shipping_address`, `billing_address` jsonb snapshots; `payment_method = 'cod'`; `shipping_method` cod/ups; `total = subtotal - discount + shipping`; guest `access_key_hash` |
| `vendor_orders` | Order's share per vendor | `status` pending/out_for_delivery/collected/cancelled; subtotal, discount share, `shipping_cents`, `shipping_detail` jsonb (method, service), total = subtotal − discount + shipping, commission (products only) |
| `order_items` | Price/title snapshot per line | survives product edits/deletes (`product_id`, `variant_id` nullable) |
| `sessions` | Sign-in sessions | only the token's SHA-256; `acting_vendor_id` for masquerade |
| `password_tokens` | Reset / invite links | hashed, single use, expiry |
| `outbox` | Pending emails | status, attempts, `run_at` backoff |
| `addresses` | Structured addresses ([addresses.md](addresses.md)) | `user_id` or `vendor_id` (at most one); one default per user; ISO country; lat/lng both or neither |
| `shipping_settings` | One row: the standard package for products without weight or size | Super admin edits it; seeded 454 g, 300×250×100 mm |
| `admin_audit` | Every non-GET by a super admin | actor, acting vendor, route, status |

## Invariants
- Snapshots: orders copy addresses, prices and titles; later edits never change a placed order.
- Discount is split across vendors by largest remainder, so vendor shares sum exactly to the order discount.
- Indexes for lists and `pg_trgm` search: migration 00006 (see [lists.md](lists.md)).

Verified against: `k-product-images` @ K5
