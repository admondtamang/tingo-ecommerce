# S — Shop API for other websites

Status: **built** (approved by the owner on 2026-12-29), live once merged
Touches: [api](../system/api.md), [cart-checkout](../system/cart-checkout.md), [data-model](../system/data-model.md),
[orders-emails](../system/orders-emails.md), [access](../system/access.md), [web](../system/web.md). Guide for developers:
[integration.md](../integration.md).

**TL;DR** — Another website can sell everything on TINGO through `/api/v1`: products, cart, shipping options, order. Each website has
a key that a super admin creates in Admin → Developer settings, with its allowed addresses, an off switch and two email switches.
`/v1` runs the same cart and checkout code as TINGO's own pages. Migration 00018, after plan R's 00017. New admin routes: 3.
Checked against: `r-order-history` @ `5dc149e` (plan R), 2026-12-29.

## Goal
A developer builds a shop on their own website, with their own cart and checkout pages. Each vendor finds its part of the order in
its normal order list.

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | What a key sells | Everything on TINGO, from every active vendor (owner's choice). `?vendor=` narrows the product list. Vendors are not asked |
| 2 | Who manages keys | Super admins only (owner's choice): `/admin/platform/api-clients`, audited like every platform route |
| 3 | Emails | Two switches per website, both on by default (owner's choice): the customer's emails (confirmation, and plan R's "on its way" and "cancelled"), the vendors' new-order alert. Read when an email would be queued, so a change counts from then on |
| 4 | Shape | A separate, versioned path over the same handlers. Rejected: adding websites to `CORS_ORIGIN` (a release per partner, and it trusts them with sign-in cookies); a widget (developers can't build their own cart) |
| 5 | The key | Public. It names the website, it is no password: anyone can read it in a browser. It allows nothing a shopper can't do. Stored as it is, so the admin can copy it again |
| 6 | What is private | `Cart-Token` and the order's `Order-Key`. Both are headers, never in the address, which is logged |
| 7 | Browsers | Any website passes the preflight, which can't carry the key; the request itself is refused unless its `Origin` is on the key's list. Without `Origin` (a server) it is allowed |
| 8 | Cookies | Ignored on `/v1`: no session, no credentials in CORS. So the Origin check of the other routes is not needed there |
| 9 | Carts | Bound to the key that created them: unknown to other keys and to TINGO, and never merged at sign-in |
| 10 | Checkout sent twice | A cart becomes one order at most, so its token identifies the order: the same request answers the same order again, `access_key` included. No idempotency key to manage. Only on `/v1`; TINGO's checkout stays as it is |
| 11 | Access key on `/v1` | HMAC of the cart token, so it can be given again without storing it |
| 12 | Limits | Per visitor (key + IP): 10 requests/s (burst 50) and 10 placed orders/min; 1 shipping or address change/s per cart (burst 30). In memory, per instance. Per website: about 60 orders/min, counted in the database. **Changed after the review**: the approved plan had 10 requests/s and 10 orders/min for a whole website, so one script with the public key could have stopped all its shoppers |
| 13 | Order link in the email | The website's own order page (`order_url` with `{number}`), or no link: the order would not open on TINGO, which doesn't have its key |
| 14 | Images | `/v1` answers full addresses; the store API keeps paths |
| 15 | Product list | Paged from the start (50, at most 100). Adding pages later would break the websites using it |
| 16 | Changes to `/v1` | Fields may be added, never renamed or removed; anything else is `/v2` |

## Design

```mermaid
sequenceDiagram
    participant B as Other website
    participant K as apiclient (key, Origin, limits)
    participant C as cart / checkout (same code as /store)
    participant DB as Postgres
    B->>K: POST /v1/cart/items (Api-Key)
    K->>DB: SELECT api_clients WHERE key
    K->>C: Owner{Token, Client}
    C->>DB: cart with api_client_id
    C-->>B: cart + Cart-Token
    B->>C: GET /v1/cart/shipping, PUT /v1/cart/shipping
    B->>C: POST /v1/checkout {expected_total}
    C->>DB: order with api_client_id + cart_token_hash, cart deleted
    C-->>B: 201 order + access_key
    Note over B,C: reply lost: same request again
    B->>C: POST /v1/checkout
    C->>DB: no cart: SELECT order WHERE cart_token_hash
    C-->>B: 201 the same order + access_key
```
Text: key → client → same handlers with the client on the cart → order stores the client and the token's hash → a repeat finds it.

### Schema (migration 00018)
| Table | Change |
|---|---|
| `api_clients` (new) | `name`, `key` unique, `origins text[]`, `order_url` ('' = none), `email_customer`, `email_vendor`, `active` |
| `carts` | `api_client_id` null = TINGO |
| `orders` | `api_client_id` null = TINGO; `cart_token_hash` unique, only for orders through `/v1` |

Only additions: the running version keeps working on it. Rolling back drops them.

### API: `/v1` (header `Api-Key` on every request)
| Route | Answer |
|---|---|
| `GET /v1/products?vendor=&category=&page=&per_page=&sort=` | `{items, total, page, per_page, sort}`; `sort`: `created_at` (default) or `-created_at` |
| `GET /v1/products/:slug` · `GET /v1/vendors` · `GET /v1/categories` | As in the store API |
| `GET /v1/cart` · `POST /v1/cart/items` · `PATCH/DELETE /v1/cart/items/:id` · `POST/DELETE /v1/cart/coupon` · `PATCH /v1/cart/customer` | The full cart |
| `GET /v1/cart/shipping` (new) | `{currency, method, area, options[]}` |
| `PUT /v1/cart/shipping` `{method, area?}` | The full cart |
| `POST /v1/checkout` `{expected_total, expected_currency?}` | 201 order with `access_key` |
| `GET /v1/orders/:number` (header `Order-Key`) | Order with each package's status and tracking |

New error codes: 401 `invalid_api_key`, 403 `api_key_off`, 403 `origin_not_allowed`, 429 `rate_limited` (wait a second), 429 `order_limit`
(wait a minute).

### API: admin (super admins, `/admin/platform`)
| Route | Purpose |
|---|---|
| `GET /api-clients` | `ListResponse` of `{id, name, key, origins, order_url, email_customer, email_vendor, active, created_at}`; sort `name`, `created_at` (default `-created_at`); `q` on name and address |
| `POST /api-clients` | Create; the server makes the key. Switches left out are on |
| `PUT /api-clients/:id` | Change everything but the key. Fields left out stay |

422 fields: `name` (1–100), `origins` (at most 10; `https://` host without a path, or `http://localhost`), `order_url` (empty, or
`https://` with `{number}`). A client is never deleted, orders point at it: turn it off instead.

### Web
Admin → Platform → **Developer settings** (`/admin/platform/developers`): the list, a form to add or edit a website, copy the key,
turn it off or on. The vendor switch says that without the alert a vendor only sees the order in the admin.

## Not in scope
Online payment; telling the partner about order changes; customer accounts; listing orders; client libraries; showing the source
website on order screens (each order stores it).

## Tests
- Go, real Postgres: key missing, unknown, off; wrong `Origin`; preflight; cookies ignored; a cart under another key and on TINGO;
  full order with two vendors; same checkout twice and twice at once; limits, and that one visitor does not hold up another; each email switch; the email's link; full image
  addresses; paging; admin routes refused to anyone but a super admin.
- TINGO's existing tests pass without changes.
- Browser, desktop and phone: a sample page on another address places an order with two vendors, built by someone who had only the
  guide ([examples/shop.html](../examples/shop.html)); the settings page.

## Risk
Orders are cash on delivery, so a script can place fake ones that hold stock. That was possible before, a public guide makes it
easier. The limits and the off switch reduce it and cancelling returns the stock; only payment or phone confirmation would stop it.

## Steps
S1 migration, key check, `/v1` → S2 checkout twice, emails → S3 settings page → S4 guide, sample page, docs → S5 release

## Docs to update when done
- [x] docs/integration.md and docs/examples/shop.html (new); docs/system: api, cart-checkout, data-model, orders-emails, access, web, overview
- [x] CLAUDE.md: Origin rule, `/v1` contract
- [x] PLAN.md row
