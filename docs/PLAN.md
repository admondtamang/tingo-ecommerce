# TINGO — plan & status

Multi-vendor apparel marketplace, **Cash on Delivery only**.
Priority: customer storefront + checkout first; admin kept minimal. No analytics or managed auth yet.

**Status (Dec 2026):** Milestones A and B are done and merged to `main` ([PR #1](https://github.com/admondtamang/tingo-ecommerce/pull/1)).
Next milestone is not chosen yet — see [Next](#next-pick-one).

## Done

### Milestone A — storefront + checkout
- [x] **Step 1 — Static UI:** home, product, cart, checkout, confirmation; desktop + mobile (from the Stitch design). → `docs/preview/step1/`
- [x] **Step 2 — Go backend**
  - [x] Skeleton: Echo, config, JSON error format, pgx pool, goose migrations, demo seed
  - [x] Catalog API: categories, products, product detail
  - [x] Server-side cart: guest `Cart-Token` (only its SHA-256 stored); every call returns the full recalculated cart; one `Calculate()` for all totals
  - [x] Coupons: platform-wide, percent/fixed, min subtotal, expiry, max uses; discount split across vendors (largest remainder)
  - [x] Checkout: one transaction; conditional stock + coupon UPDATEs; one order → one vendor order per vendor; order number `TG-<n>`; guest access key
  - [x] Email outbox + worker: `FOR UPDATE SKIP LOCKED`, SMTP (Mailpit locally), backoff retries, dead after 8 attempts; customer + vendor emails only where an address is set
- [x] **Step 3 — Wire & preview:** web talks to the real API via `/api` rewrite; server field errors shown on the form. → `docs/preview/milestone-a/`

### Milestone B — minimal admin
- [x] Password-less test sign-in (super admin / org owner), only with `DEV_LOGIN=true`; HMAC-signed HttpOnly cookie, 12 h
- [x] Org scoping: every route under `/admin/orgs/:org`; super admin sees all orgs, others only their memberships; other orgs answer 404
- [x] Vendor orders: status tabs with counts, search, detail page, mobile card layout
- [x] Status flow `pending → out_for_delivery → collected`; cancel from either open state restocks under a row lock (restocks once)
- [x] Read-only products list (category, vendor, price, total stock)
- → `docs/preview/milestone-b/`; full click-through of the running app in `docs/preview/live/`

### Quality gates (all green at merge)
- Backend: `gofmt`, `go vet`, `go test ./... -race` — 38 tests, incl. 20 concurrent checkouts for the last unit (exactly 1 wins), last coupon use, 10 concurrent cancels (restock once), cross-org access, forged/expired cookies
- Web: `npm run lint`, `tsc --noEmit`, `npm run build`
- Playwright end-to-end flows against the real stack (desktop + mobile, no horizontal overflow)

## Known gaps / tech debt
Small, none blocking. Fix opportunistically or fold into the next milestone.
- [ ] **No CI.** `make check` exists but nothing runs it on PRs → add a GitHub Actions workflow (Postgres service + `make check`).
- [ ] Cancelling a vendor order does not give back the coupon use.
- [ ] Abandoned guest carts are never cleaned up (needs a periodic delete of old carts).
- [ ] Outbox backoff: `ClaimOutbox` already increments `attempts`, so the first retry waits 10 s, not 5 s.
- [ ] `cart.NewToken` panics on `crypto/rand` failure (cannot happen on Go ≥ 1.24, but the "no panics" rule says return an error).
- [ ] Two wordings for low-stock messages ("Only N left of …" vs "Only N available in size …").
- [ ] Malformed JSON bodies answer 400, never 422 with field names.
- [ ] Checkout looks up each vendor's notification email one query at a time (fine at this scale).
- [ ] `SESSION_SECRET` unset → random per process, so admin sessions end on API restart. Set it outside local dev.
- [ ] README still describes the mock-data storefront.

## Next (pick one)
Each needs approval before work starts.

| Option | Scope | Notes |
|---|---|---|
| **C1 — CI + hardening** | GitHub Actions running `make check`; fix the tech-debt list above | Small; makes every later PR safer. Recommended first. |
| **C2 — Real auth** | Clerk (or similar) for admin; replace dev sign-in; keep org scoping | Required before any public deploy. |
| **C3 — Customer accounts** | Sign-up/sign-in, order history, merge guest cart into account cart on sign-in | Schema already has `carts.user_id`, `orders.user_id`. |
| **C4 — Vendor catalog editing** | Create/edit products and variants, stock edits, archive | Queries already drafted in `catalog.sql` (`CreateProduct`, `UpsertVariant`, …). |
| **C5 — Platform admin** | Super admin manages orgs, vendors, members, coupons, categories | Queries drafted in `platform.sql`. |
| **C6 — Deployment** | Containers for API + web, managed Postgres, real SMTP, env/secrets, domain | Needs C2 first (dev sign-in must never ship). |

Later still: analytics (queries drafted in `ops.sql`), online payments, shipping rates (shipping is free today).

## How to run (local)
```bash
make infra && make migrate && make seed   # Postgres + Mailpit (Docker), schema, demo data
cd backend && go run ./cmd/tingo dev      # API :8080 + email worker, dev sign-in on
cd web && npm install && API_URL=http://localhost:8080 npm run dev   # store :3000, admin /admin
```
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
- Admin is org-scoped; only the super admin creates orgs and vendors.
- Dev sign-in is test-only and must never be enabled in production.
