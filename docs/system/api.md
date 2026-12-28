# HTTP API

Base path behind Caddy and the Next rewrite: `/api` → Go routes below. JSON is snake_case and must match
`web/lib/types.ts`. Errors: `{"error":{"code","message","fields"?,"cart"?}}` (`httpx`). Unsafe methods must come from an
allowed Origin. Lists follow [lists.md](lists.md).

## Public store (`/store`)
| Route | Purpose |
|---|---|
| `GET /store/categories` | Category tree |
| `GET /store/products` | Active products (category, vendor filters) |
| `GET /store/products/:slug` | Product detail with sizes and stock |
| `GET /store/vendors` · `GET /store/vendors/:slug` | Vendor directory and vendor page |
| `GET /store/cart` | Current cart (guest `Cart-Token` header or session) |
| `POST /store/cart/items` · `PATCH/DELETE /store/cart/items/:id` | Add, change quantity, remove |
| `POST/DELETE /store/cart/coupon` | Apply / remove a coupon |
| `PATCH /store/cart/customer` | Save contact, structured address, billing (null = same), `save_address`, note on the cart |
| `PUT /store/cart/shipping` `{method}` | Choose `cod` or `ups`; 409 `shipping_unavailable` with the cart when not available |
| `POST /store/checkout` `{expected_total}` | Place the order from the cart ([cart-checkout.md](cart-checkout.md)); 409 `total_changed` |
| `GET /store/orders/:number` | Order page (access key for guests, or the owner's session) |
| `GET /store/account/orders` | Signed-in customer's orders |
| `GET /store/images/products/:product/:file` | An uploaded product image, read from the private bucket; cached for a year (names are never reused) |
| `GET /store/geo/autocomplete?q=&country=` | Address suggestions ([addresses.md](addresses.md)); rate limited |
| `GET/POST /store/account/addresses` · `PUT/DELETE …/:id` · `POST …/:id/default` | Customer address book (signed in) |

Every cart route answers the full recalculated cart, with its `shipping` block.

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
| `GET /admin/me` | Orgs and vendors the caller can open |
| `POST /admin/platform/vendors/:id/act` · `POST /admin/act/exit` | Start / end masquerade |
| `GET /admin/categories` | Categories for the product form |
| `GET /admin/vendors/:vendor` · `PUT …/profile` | Vendor store page (GET includes `cod_fee_cents`, `ups_enabled`, `ship_from`) |
| `PUT …/shipping` `{cod_fee_cents, ups_enabled, ship_from}` | Vendor shipping settings; UPS needs a ship-from address |
| `GET …/orders` · `GET/PATCH …/orders/:id` | Vendor orders, status changes |
| `GET/POST …/products` · `GET/PUT/DELETE …/products/:id` | Catalog editing (DELETE archives); optional weight, size, units, `free_shipping` |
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
| `GET /orders` · `GET /products` | All vendors' orders and products |
| `GET /users` · `GET/PATCH /users/:id` · `POST /users/:id/password-reset` | Members directory |
| `GET /audit` | Audit feed (keyset, `next_cursor`) |
| `GET/PUT /settings/shipping` | Standard package for products without weight or size |

`GET /healthz` — liveness.

Verified against: `k-product-images` @ K5
