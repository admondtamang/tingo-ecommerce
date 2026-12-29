# M — Vendor sites (one domain per vendor)

Status: **done** ([PR #13](https://github.com/admondtamang/tingo-ecommerce/pull/13); live since 2026-12-28, with the recommended answers to Q1 and Q2).
T1–T5 and T7 passed on the live site. T6 (the email link) passed locally only: the live test order had a phone number, no email
Touches: [web](../system/web.md), [orders-emails](../system/orders-emails.md), [DEPLOY.md](../DEPLOY.md), [plan D](D-vendor-pages-masquerade.md)

**TL;DR** — `yanglashop.vercel.app` becomes Yangla Clothing's own shop: its page, products, cart and checkout, and nothing
from other vendors. Same Vercel project, API and database as TINGO. The web app picks the vendor from the hostname.
No migration. New: one `proxy.ts`, five thin pages, one optional prop on two components, and a small Go change so the
order email links back to the right site. Adding the next vendor is one line, one setting and one domain.
Checked against: commit `b730e13`, Next 16.5.1 bundled docs, Vercel docs, and the live site on 2026-12-28.

## Update, 2026-12-28: `yangla.store`
Requested and approved by the owner after buying the domain: TINGO on `tingo.yangla.store`, each vendor on its own subdomain.
This replaces decisions 1 and 8 and the "map in the code" answer to Q2 below.

| Topic | Decision |
|---|---|
| Vendor address | `<vendor slug>.yangla.store`, for every active vendor. A rule, not a list: a new vendor needs no code, setting or DNS change. `yanglashop.vercel.app` stays as an exception |
| DNS | Stays at Cloudflare (owner's choice): one wildcard record, one for the bare domain, and two that let Vercel issue the wildcard certificate ([DEPLOY](../DEPLOY.md#domains)) |
| Allowed origins | The API accepts a page that calls its own hostname. Listing `*.yangla.store` instead was rejected: sessions are `SameSite=Lax`, and subdomains count as the same site, so any vendor site could then act for a signed-in TINGO user |
| Bare domain, `www` | `yangla.store` is Yangla Clothing's shop; `www` redirects to it (owner's choice, 2026-12-29; before that both redirected to `yangla-clothing.yangla.store`). Only `tingo.yangla.store` is the main site |
| Order of work | Deploy before DNS, or vendor subdomains show TINGO. `STORE_URL` changes only once `tingo.yangla.store` answers, because emails link to it |

## Goal
A shopper on `yanglashop.vercel.app` sees Yangla's shop at `/`, can open only Yangla's products, and has a cart and
checkout that hold only Yangla's items. TINGO at `tingo-ecommerce.vercel.app` does not change.

## Open questions
| # | Question | Recommended | Alternative |
|---|---|---|---|
| Q1 | Can shoppers sign in on the vendor site? | **No, guest checkout only.** The cart is then vendor-only without touching the cart code | Yes: an account has one cart for all of TINGO (`carts.user_id` is unique), so this needs a migration for one cart per account and site, plus sign-in pages and email links per site |
| Q2 | Where does "hostname → vendor" live? | **A map in the code** (`web/lib/vendor-sites.ts`). A new domain needs a Vercel step and a deploy anyway | A `vendors.domain` column edited by super admins: no deploy per vendor, but a migration, an admin field, and a cached lookup on every page request |

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | Vendor | Hostname `yanglashop.vercel.app` → slug `yangla-clothing` (its live slug). Locally: `yangla.localhost:3000` |
| 2 | Cart | Separate from TINGO's. The guest `Cart-Token` is in localStorage, which browsers keep per hostname, so a vendor site's cart only ever gets what was added there |
| 3 | Checkout | On the vendor site. **Replaces plan D phase 2**, which sent cart and checkout to TINGO with shared cookies. Browsers refuse cookies shared across `*.vercel.app` names, so that design cannot work here |
| 4 | Other vendors' products | The product page shows "not found" when the product's vendor is not this site's vendor |
| 5 | Pages that do not exist here | `/vendors`, `/account`, `/admin`, `/forgot-password`, `/reset-password` answer 404. Vendor staff keep using TINGO's admin |
| 6 | Branding | Header shows the vendor's logo and name instead of TINGO, without "Vendors" and account links. Page titles end in the vendor's name |
| 7 | Order email | "View your order" links to the site where the order was placed. A guest's order key is in that site's localStorage, so a TINGO link would answer "Order not found" |
| 8 | Allowed origins | Add `https://yanglashop.vercel.app` to `CORS_ORIGIN`. Without it every cart change answers 403 `bad_origin` |

"Only that vendor" is enforced by what the site shows, not by the API: a hand-written request could still put another
vendor's product in the sender's own guest cart. It harms nobody, and checkout prices and stock stay correct.

## Design

```mermaid
flowchart LR
    b1([yanglashop.vercel.app]) --> r[Vercel routing]
    b2([tingo-ecommerce.vercel.app]) --> r
    r -- "/api/*" --> api[Go API]
    r -- "the rest" --> p{proxy.ts:<br/>hostname in the map?}
    p -- "yes: /x" --> s["/site/yangla-clothing/x"]
    p -- no --> t[TINGO pages, unchanged]
    s --> api
    t --> api
```

Edges: both hostnames → Vercel routing; routing → API (`/api/*`); routing → `proxy.ts` (the rest); `proxy.ts` →
`/site/<vendor>/…` when the hostname is in the map; `proxy.ts` → TINGO pages otherwise; all pages → API.

The address bar keeps the short path. On TINGO's hostname `/site/*` answers 404, so the pages have one address.

```mermaid
sequenceDiagram
    participant S as Shopper
    participant W as Vendor site
    participant A as Go API
    participant O as outbox / worker
    S->>W: GET / (Host: yanglashop.vercel.app)
    W->>A: GET /store/vendors/yangla-clothing, /store/products?vendor=yangla-clothing
    S->>A: POST /api/store/cart/items (Origin: https://yanglashop.vercel.app)
    A-->>S: cart + Cart-Token (kept in this site's localStorage)
    S->>A: POST /api/store/checkout
    A->>O: order_confirmation {order_id, site: Origin}
    O-->>S: email, link https://yanglashop.vercel.app/orders/<number>
```

### Schema
No migration. `order_confirmation` in `outbox.payload` gains an optional `site`. Rows without it use `STORE_URL`.

### API
No route or response changes. `POST /store/checkout` copies the `Origin` header, already checked by
`server.sameOrigin`, into the outbox payload.

### Web
| File | Change |
|---|---|
| `lib/vendor-sites.ts` (new) | `{ "yanglashop.vercel.app": "yangla-clothing", "yangla.localhost": "yangla-clothing" }` |
| `proxy.ts` (new) | Rewrite by hostname; skips `/api`, `/_next` and any path with a dot (product photos live under `/products/*.webp`) |
| `app/site/[vendor]/layout.tsx` (new) | Page titles with the vendor's name |
| `app/site/[vendor]/vendor-header.tsx` (new) | The vendor's header on every page; not found for an unknown or inactive vendor |
| `app/site/[vendor]/…` (new) | `page`, `products/[slug]`, `cart`, `checkout`, `orders/[number]`: the existing views with the vendor header |
| `components/vendor-shop.tsx`, `product-details.tsx` (new) | Page bodies moved out of `/vendors/[slug]` and `/products/[slug]`, so both sites share them |
| `components/site-header.tsx` | Optional `vendor`: its logo and name, no "Vendors" or account links |
| `components/product-purchase.tsx` | Optional prop: no "Sold by" link, since `/vendors/*` does not exist here |

### Backend
| File | Change |
|---|---|
| `checkout/handler.go`, `request.go`, `order.go`, `checkout.go` | Pass the checked `Origin` into `OrderConfirmationPayload.Site` |
| `notify/worker.go` | Build the order link from `Site`, or `STORE_URL` when empty |

## Risks
| Risk | Handling |
|---|---|
| `yanglashop.vercel.app` is free today, but anyone can take it until we add it | Add it as soon as the site is deployed |
| The Vercel docs show `vercel domains add` with bought domains, not `.vercel.app` names | **Checked live:** it accepts them |
| Photos on the second hostname | Every photo was a 404 after the first deploy, so check each image URL (T7) |
| Hostname as seen by Next behind Vercel Services | **Checked live (T1):** it is the visitor's hostname |
| The same product on two addresses can split search ranking | Accepted for the demo; add canonical links before a real launch |

## Not in scope
Accounts on vendor sites (Q1), a domain field in the admin (Q2), per-vendor colours, vendor-branded emails, bought
domains, Caddy support for more than one hostname.

## Tests
Go, against real Postgres: checkout with a vendor-site `Origin` stores `site`; the email links there; an old payload
without `site` links to `STORE_URL`; an origin that is not allowed still gets 403.

`web/` has no test runner, so these run in a browser, on desktop and phone sizes, locally and then live:

| # | Check | Passes when |
|---|---|---|
| T1 | Open `/` on the vendor site | Yangla's header and products only; TINGO's `/` still lists every vendor |
| T2 | Open another vendor's product URL there | "Not found" page. (It answers HTTP 200, a known issue in PLAN.md, so check the page and not the status) |
| T3 | `/admin`, `/account`, `/vendors` there; `/site/yangla-clothing` on TINGO | 404 |
| T4 | Add on the vendor site, then open TINGO's cart in the same browser, and the other way round | Neither cart shows the other's items |
| T5 | Guest checkout there | Order created with one package, from Yangla |
| T6 | Open the link in the order email in that browser | The order opens on the vendor site |
| T7 | Request every image, script and style on `/` and a product page | No failed requests |

## Steps
1. **M1 — Site:** map, proxy, pages, header. Runs locally at `yangla.localhost:3000`.
2. **M2 — Order link:** Go change and tests.
3. **M3 — Checks and docs:** `make check`, T1–T7 locally, docs below, PR.
4. **M4 — Go live:** add the origin to `CORS_ORIGIN`, deploy, add the domain to the project, run T1–T7 live.

Rollback: remove the domain from the project. TINGO is not affected.

## Docs to update when done
- [x] `docs/system/web.md`: vendor-site pages and `proxy.ts`
- [x] `docs/system/orders-emails.md`: `site` in the payload
- [x] `docs/DEPLOY.md`: how to add a vendor domain (map, `CORS_ORIGIN`, Vercel domain)
- [x] `docs/plans/D-vendor-pages-masquerade.md`: phase 2 replaced by this plan
- [x] `docs/PLAN.md`: row for M
