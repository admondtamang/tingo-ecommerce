# TINGO — plan & status

Priority: customer storefront + checkout. Admin minimal. No analytics, no Clerk for now.

## Milestone A — storefront + checkout
- [x] **Step 1 — Static UI** (Next.js on mock data): home, product, cart, checkout, confirmation; desktop + mobile. *Approved.*
- [x] **Step 2 — Go backend** (2 parallel agents)
  - [x] Shared skeleton: Echo, config, error format, DB pool, migrations, seed data
  - [x] Agent 1: catalog API + cart API (`Cart-Token`, calculator, coupons)
  - [x] Agent 2: checkout transaction, outbox worker, customer/vendor emails, concurrency tests
- [x] **Step 3 — Wire & preview**: swap `web/lib/api.ts` to the real API, run flow, Mailpit emails, API log — done, see `docs/preview/milestone-a/`

## Milestone B — minimal admin
- [x] Passwordless test login (Super admin / Vendor), dev mode only
- [x] Vendor orders list + status changes (restock on cancel) — done, see `docs/preview/milestone-b/`
- [ ] Read-only products list

## Later
Clerk login, customer accounts + cart merge, analytics, full admin catalog, platform management, deployment.

## Decisions
- Go + Echo + sqlc + Postgres; Next.js frontend.
- Modular monolith (no microservices).
- Cart stored server-side; guest carts via `Cart-Token`.
- Multi-vendor carts allowed; one order split into per-vendor sub-orders.
- Platform-wide coupons; stock taken at order creation, returned on cancel.
- Emails via transactional outbox; skipped when no address is configured.
