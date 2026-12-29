# HTTP API

Base path behind Caddy and the Next rewrite: `/api` → Go routes below. JSON is snake_case and must match
`web/lib/types.ts`. Errors: `{"code","message","fields"?,"cart"?}` (`httpx`). Unsafe methods must come from an
allowed Origin, except on `/v1`. Lists follow [lists.md](lists.md).

## Public store (`/store`)
| Route | Purpose |
|---|---|
| `GET /store/categories` | Category tree, not paged. `?vendor=<slug>`: only the categories in which that vendor has an active product, and the parents of those subcategories; unknown vendor: `[]` |
| `GET /store/products` | Active products, paged ([lists.md](lists.md)): 50 per page; `vendor` and `category` filters (a category includes its subcategories). Sort `created_at` (default, oldest first), `-created_at`, `price`, `-price` (both: dollars first, then by amount) |
| `GET /store/products/:slug` | Product detail with sizes and stock |
| `GET /store/vendors` | Vendor directory: active vendors with an active product. Paged, 24 per page, sort `name` (default) or `-name` |
| `GET /store/vendors/:slug` | Vendor page (with `theme` and `photos` of its own site) |
| `GET /store/cart` | Current cart (guest `Cart-Token` header or session) |
| `POST /store/cart/items` `{variant_id, quantity, replace_cart?}` · `PATCH/DELETE /store/cart/items/:id` | Add, change quantity, remove. An item in another currency than the cart's: 409 `currency_mismatch` with the cart; with `replace_cart: true` the cart is emptied first (coupon and contact stay) |
| `POST/DELETE /store/cart/coupon` | Apply / remove a coupon |
| `PATCH /store/cart/customer` | Save contact, structured address, billing (null = same), `save_address`, note on the cart |
| `PUT /store/cart/shipping` `{method, area?}` | Choose `cod` or `ups`, and `inside_valley` or `outside_valley` when the options carry an `area` (left out: the stored one stays; unknown: 422 on `area`); 409 `shipping_unavailable` with the cart when not available |
| `POST /store/checkout` `{expected_total, expected_currency?}` | Place the order from the cart ([cart-checkout.md](cart-checkout.md)); 409 `total_changed` when either differs; 422 on `delivery_area` when an area still has to be picked |
| `GET /store/orders/:number` | Order page (access key for guests, or the owner's session). Each `vendor_orders[]` has its `id`, `status` and `tracking` ([orders-emails.md](orders-emails.md#tracking)) |
| `GET /store/account/orders` | All orders of the signed-in customer. Paged, 24 per page, sort `-created_at` (default) or `created_at` |
| `GET /store/images/products/:product/:file` | An uploaded product image, read from the private bucket; cached for a year (names are never reused) |
| `GET /store/geo/autocomplete?q=&country=` | Address suggestions ([addresses.md](addresses.md)); rate limited |
| `GET/POST /store/account/addresses` · `PUT/DELETE …/:id` · `POST …/:id/default` | Customer address book (signed in) |

Every cart route answers the full recalculated cart, with its `shipping` block. The one exception is `GET /store/cart/shipping`:
only that block, with the currency.
Products, cart items, `totals` and account orders carry `currency` (`USD` or `NPR`).

## Shop API for other websites (`/v1`)
What developers read: [integration.md](../integration.md). The same handlers as `/store`, behind `apiclient.Authenticate`
(`backend/internal/apiclient`). These shapes are a promise to other websites: add fields, never rename or remove one.

| Route | Differs from `/store` |
|---|---|
| `GET /v1/products` · `/v1/products/:slug` · `/v1/categories` | Same |
| `GET /v1/vendors` | A plain list of all vendors by name, not paged: other websites rely on it |
| `/v1/cart`, `/v1/cart/items`, `/coupon`, `/customer`, `/shipping` | Same; only carts made with this key |
| `POST /v1/checkout` | Same body. A cart that was already ordered answers its order again ([cart-checkout.md](cart-checkout.md#shop-api-v1)) |
| `GET /v1/orders/:number` | The access key comes in the `Order-Key` header |

Not there: accounts, saved addresses, address suggestions, the vendor page, images (answers carry full image addresses).

```mermaid
flowchart LR
    R["/v1/… with Api-Key"] --> K{Known key?}
    K -- no --> E1[401 invalid_api_key]
    K -- yes --> A{On?}
    A -- no --> E2[403 api_key_off]
    A -- yes --> O{"Origin on its list,<br/>or none (server)?"}
    O -- no --> E3[403 origin_not_allowed]
    O -- yes --> L{"10/s per visitor,<br/>burst 50?"}
    L -- over --> E4[429 rate_limited]
    L -- ok --> H[store handler,<br/>cart bound to the key]
```
Text: key → on → address → limit → handler. CORS lets any website pass the preflight (it can't carry the key) and never allows cookies.

## Auth (`/auth`)
| Route | Purpose |
|---|---|
| `POST /auth/register` · `/login` · `/logout` | Rate limited (register, login) |
| `POST /auth/password/forgot` · `/password/reset` | Reset by email link |
| `GET/PATCH /auth/me` · `POST /auth/password` | Account (signed in) |

## Admin (`/admin`, signed in, admin or super admin; non-GET by super admins audited)
| Route | Purpose |
|---|---|
| `GET/POST /admin/dev-login` | Password-less sign-in, only with `DEV_LOGIN=true` |
| `GET /admin/me` | Orgs and vendors (each with its `currency`) the caller can open |
| `POST /admin/platform/vendors/:id/act` · `POST /admin/act/exit` | Start / end masquerade |
| `GET /admin/categories` | Categories for the product form |
| `GET /admin/vendors/:vendor` · `PUT …/profile` | Vendor store page (GET includes `currency`, `cod_fee_cents`, `outside_valley_fee_cents`, `shipping_carrier` (`ups`, or null: the vendor delivers itself), `ship_from`). PUT: `theme` (`classic`, `gallery`; otherwise 422) and `photos` (at most 6) keep their value when left out |
| `PUT …/shipping` `{cod_fee_cents, outside_valley_fee_cents?, shipping_carrier, ship_from, currency?}` | Vendor shipping settings; `shipping_carrier` is `ups` or `""` (none); UPS needs a ship-from address and a USD vendor (422 on `shipping_carrier`). Left out: 422 `page_outdated`, because that page was opened before plan T and would turn UPS off. `outside_valley_fee_cents`: rupee vendors only (else 422); null or left out means one fee everywhere. `currency` is the one the fee was typed in: 409 `currency_changed` after a switch |
| `PUT …/currency` `{currency}` | Switch what the vendor sells in (owners only). In one transaction: currency, delivery fee 0, no outside fee, UPS off, active products → draft. Answers the vendor plus `hidden_products`; the same currency changes nothing; unknown: 422 |
| `GET …/orders` · `GET/PATCH …/orders/:id` | Vendor orders, status changes; `currency` is the order's, `delivery_area` the area picked (or null), `tracking` the package's tracking (or null). One order also has `timeline` and `customer_history` ([orders-emails.md](orders-emails.md#order-history)) |
| `POST …/orders/:id/notes` `{text}` | Add a private note, 1–1,000 characters (else 422 on `text`), also to a finished order. 201 with the order |
| `POST …/orders/:id/emails/:email/retry` | Send a failed email again; `:email` is the timeline entry's `id`. Answers the order. 404 when it is not this package's email; 409 `email_not_failed` when it did not fail |
| `PUT …/orders/:id/tracking` `{carrier, tracking_number}` | Set the package's tracking number (`carrier`: `ups`; `1Z` + 16 letters or digits, spaces and case don't matter) or remove it (`""`). Answers the order with what UPS says. 422 on `tracking_number` or `carrier`; 409 `order_final` once collected or cancelled |
| `GET/POST …/products` · `GET/PUT/DELETE …/products/:id` | Catalog editing (DELETE archives); optional weight, size, units, `free_shipping`. `currency` is what the price was typed in. 409 `currency_changed` when the one sent differs from the vendor's, or when a PUT sends none and the stored one differs |
| `POST …/products/:id/images` (multipart) · `DELETE …/images/:image_id` · `PUT …/images/reorder` | Product images: upload (JPEG/PNG/WebP/AVIF, max 5 MB each, 10 per product, 50 MB per request; every other route takes at most 1 MB), delete, reorder; first image is the primary `image_url` |
| `GET/POST …/members` · `PATCH/DELETE …/members/:user` | Members (writes: owners only) |

`…` = `/admin/vendors/:vendor`; `requireVendor` answers 404 for a vendor the caller can't see.

## Platform (`/admin/platform`, super admin only, 403 while acting as a vendor)
| Route | Purpose |
|---|---|
| `GET/POST /orgs` | Organizations |
| `GET/POST /vendors` · `PUT /vendors/:id` | Vendors |
| `GET/POST /coupons` · `PUT/DELETE /coupons/:id` | Coupons (used coupons are deactivated, not deleted) |
| `GET/POST /categories` · `PUT/DELETE /categories/:id` | Categories |
| `GET/POST /api-clients` · `PUT /api-clients/:id` | Websites that sell through `/v1`: `{name, origins[], order_url, email_customer, email_vendor, active}`; the server makes the `key` and it never changes. PUT keeps what is left out. No DELETE: turn it off. 422 on `name`, `origins`, `order_url` |
| `GET /orders` · `GET /products` | All vendors' orders (one row per package) and products |
| `GET /orders/:number` | The primary order with all its packages, same shape as `GET /store/orders/:number`. Read-only |
| `GET /users` · `GET/PATCH /users/:id` · `POST /users/:id/password-reset` | Members directory |
| `GET /audit` | Audit log, newest first, paged like every list |
| `GET/PUT /settings/shipping` | Standard package for products without weight or size |
| `GET/PUT/DELETE /settings/carriers/:carrier` | A delivery company's credentials; `ups` is the only one (else 404). Answers never contain the secret (`secret_saved` says whether it is on). PUT `{client_id, client_secret, account_number, environment}`: an empty secret keeps the saved one; UPS has to accept a sign-in, a sample quote and a tracking lookup first, else 422 `carrier_refused` (with UPS's words) or 503 `carrier_unavailable` and nothing is saved; 503 `settings_key_missing` without `SETTINGS_KEY`. DELETE turns it off |

`GET /healthz` — liveness.

Verified against: plan V, API of release 2 (`/store` lists), 2026-12-29; branch `r-vendor-carrier`, 2026-12-29 (plan T: carrier setting); `s-shop-api` (plan S: shop API); the rest `r-order-history` (plan R), same day
