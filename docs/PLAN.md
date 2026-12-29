# TINGO — plan & status

Multi-vendor apparel marketplace, **Cash on Delivery only**.
Priority: customer storefront + checkout first; admin kept minimal. Built-in auth (no managed provider); no analytics yet.

**Status (Dec 2026):** Milestones A and B are done, merged to `main` ([PR #1](https://github.com/admondtamang/tingo-ecommerce/pull/1)),
and checked item by item against the original requirements (see [Acceptance](#acceptance-check)).
C1–C6 are merged to `main` (PRs #3–#6). **Milestone D phase 1** — vendor pages, vendor switcher, super-admin
masquerade ([spec](plans/D-vendor-pages-masquerade.md)) — is merged (PR #7). **D follow-up** (super admins edit
directly, Members directory, Yangla demo vendor) is on branch `e-admin-users`, awaiting review.
Live on Vercel with demo data ([plan L](plans/L-vercel.md)); going live for real still needs paid plans.

## Waiting on a decision
- [ ] **Go live:** host (Vercel) and Postgres (Neon) are chosen and running with demo data. Open: paid plans (the free database runs out mid-month; see [plan L](plans/L-vercel.md)).
- [ ] **Coupon on cancel:** should cancelling a vendor order give the coupon use back? (Today it does not.)
- [ ] Delete the stale `docs-live-preview` branch on GitHub (its screenshots are in `docs/preview/live/`).

## Done

### Milestone A — storefront + checkout
- [x] **Step 1 — Static UI:** home, product, cart, checkout, confirmation; desktop + mobile (from the Stitch design). → `docs/preview/step1/`
- [x] **Step 2 — Go backend**
  - [x] Skeleton: Echo, config, JSON error format, pgx pool, goose migrations, demo seed
  - [x] Catalog API: categories, products, product detail
  - [x] Server-side cart: guest `Cart-Token` (only its SHA-256 stored); every call returns the full recalculated cart; one `Calculate()` for all totals
  - [x] Coupons: platform-wide, percent/fixed, min subtotal, expiry, max uses; discount split across vendors (largest remainder)
  - [x] Checkout: one transaction; conditional stock + coupon UPDATEs; one order → one vendor order per vendor; order number `TG-<n>`; guest access key
  - [x] Email outbox + worker: `FOR UPDATE SKIP LOCKED`, SMTP (Mailpit locally), backoff retries, dead after 56 attempts, about 24 h (8 until plan R); customer + vendor emails only where an address is set
- [x] **Step 3 — Wire & preview:** web talks to the real API via `/api` rewrite; server field errors shown on the form. → `docs/preview/milestone-a/`

### Milestone B — minimal admin
- [x] Password-less test sign-in (super admin / org owner), only with `DEV_LOGIN=true` (since C2 it issues a normal DB session)
- [x] Org scoping: every route under `/admin/orgs/:org`; super admin sees all orgs, others only their memberships; other orgs answer 404.
  Access is per **organization**, not per vendor: `owner@knitlab.co` (Northwind) sees KnitLab Studio and Northline Apparel, never Base Loom.
- [x] Vendor orders: status tabs with counts, search, detail page, mobile card layout
- [x] Status flow `pending → out_for_delivery → collected`; cancel from either open state restocks under a row lock (restocks once)
- [x] Read-only products list (category, vendor, price, total stock)
- → `docs/preview/milestone-b/`; full click-through of the running app in `docs/preview/live/`

### C1 — CI + hardening
- [x] GitHub Actions (`.github/workflows/ci.yml`): backend job with a Postgres 16 service (`sqlc diff`, `gofmt`, `go vet`, `go test -race`); web job (lint, `tsc`, build). `make check` runs the same.
- [x] Guest carts idle for 30 days are deleted hourly by the worker (`cart.RunJanitor`; migration `00002` adds a partial index)
- [x] Outbox backoff: first retry waits 5 s, doubling, capped at 30 min
- [x] `cart.NewToken` returns an error instead of panicking
- [x] One low-stock wording everywhere: "Only N left of {title} ({size})."
- [x] Wrong-typed JSON fields answer 422 with the field name ("Must be a whole number."); unparseable JSON stays 400
- [x] Checkout loads all vendors' notification emails in one query
- [x] ~~`tingo api` refuses to start without a `SESSION_SECRET`~~ — superseded in C2: sessions live in Postgres, no secret needed
- [x] README and `.env.example` describe the real stack

### C2 — Built-in auth
- [x] Email + password in the Go API (`internal/auth`); argon2id (PHC string, m=19 MiB, t=2, p=1); unknown emails cost the same time
- [x] Sessions in Postgres (migration `00003`): HttpOnly `tingo_session` cookie holds a random token, only its SHA-256 is stored; 30 days, sliding; `Secure` when `STORE_URL` is https; `SameSite=Lax`; new session on every sign-in
- [x] Unsafe requests from another Origin are refused (403), on top of SameSite
- [x] Login lockout (5 failures → 15 min) and per-IP rate limit on register/login/reset/password change (429)
- [x] Forgot / reset password by email: token created by the worker at send time (never stored in the outbox), 1 h, single use; reset ends every session
- [x] Change password ends the user's other sessions
- [x] Dev sign-in kept only behind `DEV_LOGIN=true`; `SESSION_SECRET` removed
- [x] Janitor (worker, hourly): idle guest carts, expired sessions, old password links

### C3 — Customer accounts
- [x] `/account/register`, `/account/login`, `/forgot-password`, `/reset-password`; account button in the header
- [x] `/account`: order history (number, date, items, total, per-vendor statuses), change name, change password, sign out
- [x] Signed-in users get an account cart (any device); on sign-in the guest cart merges in (quantities summed, capped at 99; coupon and contact details kept)
- [x] Orders placed while signed in are linked to the account and readable without the access key; checkout prefills name/email

### C4 — Vendor catalog editing
- [x] Create / edit / archive products under `/admin/orgs/:org/products`; vendor must belong to the org
- [x] Sizes with SKU + stock; stock edits are applied as a **difference** (`stock_was`), so sales during an edit are not lost; never below 0 (409)
- [x] Optimistic locking on `updated_at`: a stale save answers 409 with a reload action
- [x] Validation per field and per size row (duplicate SKU, image URL, compare-at > price, active needs price + image)
- [x] Members: owners invite by email (invite link via the outbox, 7 days), change role, remove; the last owner can't be removed or demoted (row-locked)

### C5 — Platform admin (super admin only; other users get 404)
- [x] Organizations: list (vendor / member counts), create; jump to an org's members
- [x] Vendors: list all, create in any org, edit (notification email, commission, dispatch time, COD, active)
- [x] Coupons: create, edit (max uses can't drop below uses), delete — a used coupon is deactivated instead
- [x] Categories: two-level tree, create, edit, delete only when it has no products or children

### C6 — Deployment ([runbook](DEPLOY.md))
- [x] Images: API = one static Go binary on distroless (non-root, built-in `healthcheck`); web = Next.js `standalone` on Node 22 alpine
- [x] `deploy/compose.yml`: Caddy (automatic HTTPS, security headers, `/api/*` straight to the API), one-shot `migrate` before `api`/`worker`, `web`; read-only containers, `no-new-privileges`; optional bundled Postgres (`--profile db`)
- [x] `APP_ENV=production`: startup checks (no `DEV_LOGIN`, https `STORE_URL`/`CORS_ORIGIN`, `DATABASE_URL` set, SMTP TLS mode, credentials only over TLS), JSON logs, `seed`/`dev` refused
- [x] SMTP for real providers: auth, `starttls` (required, no downgrade) or implicit `tls`
- [x] `tingo create-admin`: first super admin in an empty production database, via a one-time set-password link
- [x] HTTP server timeouts; `CORS_ORIGIN` takes a comma-separated list
- [x] CI builds both images on every PR and pushes them to GHCR (`<sha>`, `latest`) on `main`
- [x] Verified locally in production mode behind Caddy: HTTPS, `Secure` cookie, headers, checkout + worker email, create-admin flow, dev sign-in 404, rate limit not bypassable with a forged `X-Forwarded-For`

### Quality gates (all green at merge)
- CI runs on every PR and push to `main`
- Backend: `sqlc diff`, `gofmt`, `go vet`, `go test ./... -race` — 63 tests, incl. 20 concurrent checkouts for the last unit (exactly 1 wins), last coupon use, 10 concurrent cancels (restock once), cross-org and cross-vendor access, masquerade (expiry, platform lock, audit order), super-admin direct edits and audit, user directory (filters, edit, reset), forged/expired sessions, lockout, rate limit, cart merge, concurrent last-owner removal, production config checks, SMTP TLS/auth modes
- Web: `npm run lint`, `tsc --noEmit`, `npm run build`
- Playwright end-to-end flows against the real stack (desktop + mobile, no horizontal overflow)

## Acceptance check
Original requirements vs. what shipped (verified Dec 2026).

| Requirement | Milestone | Status |
|---|---|---|
| Storefront: home, product, cart, checkout, confirmation; desktop + mobile, from the Stitch design | A | ✅ |
| Server-side cart: separate API calls, totals recalculated on every change, single source of truth | A | ✅ |
| Items from several vendors in one cart; order split per vendor | A | ✅ |
| Guest checkout, Cash on Delivery only | A | ✅ |
| Platform-wide coupons | A | ✅ |
| Stock taken at order creation, no overselling (20 concurrent buyers, 1 unit → 1 order) | A | ✅ |
| On order: email customer and vendor, only where an address is set | A | ✅ |
| SMTP via Mailpit locally, with retries | A | ✅ |
| Plain test login, no password: super admin + one vendor, test only | B | ✅ |
| Super admin sees every org; vendor sees only its org | B | ✅ |
| Vendor orders: list, status changes, restock on cancel (exactly once) | B | ✅ |
| Minimal admin: read-only products | B | ✅ |
| Real auth (password, sessions, reset) | C2 | ✅ |
| Customer accounts, order history, guest cart merge | C3 | ✅ |
| Vendor product editing, members | C4 | ✅ |
| Platform admin: orgs, vendors, coupons, categories | C5 | ✅ |
| Deployable: containers, HTTPS, production config checks, real SMTP | C6 | ✅ (deployed with demo data, see L) |
| One marketplace, a page per vendor (`/vendors/[slug]`), "Sold by" links | D | ✅ (subdomains: phase 2) |
| Org members switch between their vendors, one at a time | D | ✅ |
| Super admin: no switcher; platform lists + act as any vendor, enter/exit, audited | D | ✅ |

Not done yet: a production launch with real data, analytics (see Next).

## Milestone D — vendor pages, switcher, masquerade ([spec](plans/D-vendor-pages-masquerade.md))
Phase 1 done (PR #7):
- [x] 1. Admin works inside one vendor: routes under `/admin/vendors/:vendor`, queries filtered by `vendor_id`, products
  created for the vendor in the path; `/admin/me` lists each org with its vendors; vendor switcher grouped by org
- [x] 2. Masquerade: super admin acts as one vendor (owner rights) from the platform vendors list; state on the server
  session (migration 00004), max 2 h, ends on exit or sign-out; platform screens 403 while acting; start, exit and every
  change request in `admin_audit`; teal banner with Exit; audit log page. Super admins have no switcher.
- [x] 3. Platform-wide orders and products, read-only, vendor filter; opening one acts as its vendor. Super admins land here.
- [x] 4. Vendor pages: `/vendors` directory, `/vendors/[slug]` (banner, logo or initials, facts, description, active
  products with filter and sort), "Sold by" links; admin Store page for owners and staff (migration 00005)
- [x] 5. Docs, Playwright smoke (desktop + phone), PR

Follow-up (branch `e-admin-users`, awaiting review):
- [x] Super admins edit orders, products and members directly as TINGO admin (no masquerade):
  `/admin/platform/v/[vendor]/{orders,products}/[id]` and `/members`, with a "editing as TINGO admin" strip.
  `requireVendor` admits super admins for every vendor. "Act as" stays on the Vendors list to see a vendor's own view.
- [x] Every non-GET request by a super admin is written to `admin_audit` (`auditSuperAdmin`), with the vendor in the
  path, else the vendor acted as, else none (platform changes)
- [x] Members directory (`/admin/platform/users`): everyone, admins or customers, search, paging, each account's
  organizations (with role) and vendors; account page to edit name and email and send a password reset link
- [x] Demo data: organization Yangla, vendor Yangla Clothing (4 tees from yangla.vercel.app), owner `owner@yangla.store`

Next phases (each needs approval):
- [x] Phase 2: a domain per vendor, done as [plan M](plans/M-vendor-sites.md) (own cart and checkout instead of shared cookies)
- [ ] Phase 3: uploads to S3 or MinIO (switch by config) for logos, banners and product images

## Known gaps / tech debt
The C1 list is fixed (see [C1](#c1--ci--hardening)). Open:
- [ ] Cancelling a vendor order does not give back the coupon use — waiting on the decision above.
- [ ] Unknown product and vendor pages show the 404 page but answer HTTP 200 (`notFound()` runs inside a streamed
  `<Suspense>`). Search engines may index them; fix by resolving the slug before streaming.
- [ ] The audit log shows the newest 200 rows only (no paging yet).

## Next (pick one)
Each needs approval before work starts.

| Option | Scope | Notes |
|---|---|---|
| ~~C1 — CI + hardening~~ | Done | See [C1](#c1--ci--hardening). |
| ~~C2 — Real auth~~ | Done | Built-in (argon2id + DB sessions). |
| ~~C3 — Customer accounts~~ | Done | |
| ~~C4 — Vendor catalog editing~~ | Done | |
| ~~C5 — Platform admin~~ | Done | |
| ~~C6 — Deployment~~ | Done (setup); going live needs a host and accounts | See [DEPLOY.md](DEPLOY.md). |
| **F — Lists: paging, sort, filters, search** | Admin part built (F1–F5, F8); perf fixes (F9) and storefront (F6–F7) next | [Plan](plans/F-lists-search.md) — fixes admin orders stuck at the newest 50, the silent 500-product cap and the 200-row audit cap |
| **G — Checkout: contact and billing** | Built | Separate email and phone (one required); billing details separate from shipping, "same as shipping" by default; stored in `orders.billing_address` (migration 00007) and shown on the order page and admin order detail |
| **I — Addresses, UPS rates, COD fee, free shipping** | Done: addresses + autocomplete + address book, product weight/size/free shipping, vendor COD fee + UPS + ship-from, standard package, live UPS rates on the cart, checkout from the cart (`expected_total`), shipping on orders and emails | [Plan](plans/I-shipping.md) |
| **H — Cache for the public API** | Next after I | Outline at the end of the I plan |
| **D — Vendor pages + masquerade** | Phase 1 merged; follow-up awaiting review; phase 2 replaced by M | [Spec](plans/D-vendor-pages-masquerade.md) |
| **K — Product images (MinIO/S3)** | Done: S3/MinIO storage, multi-image gallery, variant images, admin upload/delete/reorder, storefront gallery | [Plan](plans/K-product-images.md) |
| **L — Deploy to Vercel** | Live with demo data; every merge to `main` is released by CI | [Plan](plans/L-vercel.md) |
| **M — Vendor sites (a domain per vendor)** | `<vendor slug>.yangla.store` for every vendor, TINGO on `tingo.yangla.store`; guest checkout only | [Plan](plans/M-vendor-sites.md) |
| **N — Vendor themes** | Done: owners and staff pick Classic or Gallery for their own site on the Store page; Yangla uses Gallery. Not built: a screen for the Gallery photos | [Plan](plans/N-vendor-themes.md) |
| **O — Vendor currency (USD or NPR)** | Built: owners pick the currency on the Store page, one currency per cart, orders keep theirs, no exchange rates; Yangla demo tees are Rs 1,200 | [Plan](plans/O-vendor-currency.md) |
| **P — Delivery fees inside and outside Kathmandu Valley** | Built: a rupee vendor can set a second fee for outside the valley on the Store page; the shopper picks the area at checkout and the order keeps it | [Plan](plans/P-delivery-areas.md) |
| **Q — UPS settings in the admin, order tracking** | Built: super admins enter the UPS credentials in Admin → Shipping (checked with UPS, stored encrypted); a tracking number per package; the shopper's order page shows the real status. Open: working UPS credentials, how a UPS order is paid | [Plan](plans/Q-ups-tracking.md) |
| **R — Order history, delivery emails, primary order** | Built: a history on every package (who changed what, private notes, which emails went out, "Send again"); emails when a package leaves or is cancelled, retried for about 24 hours; how the customer's other orders ended; search by phone; super admins see the whole order with all its packages. Not built: refunds, address edits, orders by hand | [Plan](plans/R-order-history.md) |
| **S — Shop API for other websites** | Built: other websites sell everything on TINGO through `/api/v1` with their own cart and checkout pages; a super admin adds each website and its email switches in Admin → Developer settings. Not built: online payment, telling the website about order changes | [Plan](plans/S-shop-api.md) · [Guide](integration.md) |
| **T — Carrier setting without a company name** | Release 1 built: a vendor stores which delivery company it ships with (`shipping_carrier`) instead of `ups_enabled`; nothing changes on screen. Open: release 2 drops the old column, at least a day after release 1 is live | [Plan](plans/T-vendor-carrier.md) |
| **U — One design system** | Built: TINGO's store, account pages and admin are rebuilt from the OA design system, in Light, Dark and Vineyard; vendor shops keep their own look, in their own folder and stylesheet; ESLint refuses native controls and one-off colours; sessions pull in new components from the artifact. Open: OA's blue is below the contrast minimum for text (one line to change) | [Plan](plans/U-design-system.md) · [Rules](system/design.md) |
| **V — Pages in the admin, endless scrolling in the shops** | Built: a page bar under every admin list, with a menu to jump to a page; the audit log has numbered pages and a total; products, vendors and a customer's orders load 24 at a time while scrolling, and pause after 120; category and sort are in the address; "Newest" really is newest first. Not built: a search box, price and size filters | [Plan](plans/V-pagination.md) · [Lists](system/lists.md) |
| **W — Submenus in the admin sidebar** | Built: the super admin's ten links are five rows (All orders, Catalog, Coupons, Accounts, Settings), three of them with a submenu, also in the collapsed sidebar and on phones; an organization's members page now shows where it is. Vendors' sidebar is unchanged | [Plan](plans/W-admin-navigation.md) |

Later still: analytics (queries drafted in `ops.sql`), online payments.

## How to run (local)
```bash
make infra && make migrate && make seed   # Postgres + Mailpit (Docker), schema, demo data
cd backend && go run ./cmd/tingo dev      # API :8080 + worker (emails, cart cleanup), dev sign-in on
cd web && npm install && API_URL=http://localhost:8080 npm run dev   # store :3000, admin /admin
```
Demo accounts (password `tingo-demo-pass`): `admin@tingo.store` (super admin), `owner@knitlab.co` (owner of Northwind: KnitLab, Northline), `owner@yangla.store` (owner of Yangla: Yangla Clothing), `shopper@tingo.store` (customer).
Mailpit inbox: http://localhost:8025 · demo coupons: `WELCOME10`, `WINTER20` (over $100), `FALL15` (expired).
To share a local run, tunnel port **3000** (it serves pages and proxies `/api`), e.g. `ssh -p 443 -R0:localhost:3000 qr@free.pinggy.io`.
Cloud Claude sessions cannot open public tunnels (their egress proxy re-terminates TLS), so previews from there are screenshots.

## Decisions
- Go + Echo + sqlc + pgx + Postgres; Next.js 16 (App Router, Cache Components) + Tailwind v4.
- Modular monolith (no microservices).
- Money is integer cents everywhere.
- Cart is server-side and the single source of truth; guests identified by `Cart-Token`.
- Multi-vendor carts; one order split into per-vendor orders, each with its own status, discount share and commission.
- Platform-wide coupons. Stock is taken at order creation (conditional UPDATE) and returned on cancel.
- Emails only through the transactional outbox; skipped when no address is configured.
- Admin works one vendor at a time; roles are per organization and cover all its vendors. Only the super admin creates
  orgs and vendors, and reaches vendor screens only by acting as the vendor (audited, max 2 h).
- Built-in auth: argon2id passwords, opaque session tokens in Postgres (revocable), Origin check + SameSite cookie for CSRF.
- Dev sign-in is test-only and must never be enabled in production.
