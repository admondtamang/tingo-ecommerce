# Milestone D — vendor pages, vendor switcher, masquerade

Approved Dec 2026. Visual version with diagrams: the "Vendor pages and masquerade plan" artifact.
Status is tracked in [PLAN.md](../PLAN.md); this file is the spec agents work from.

## Goal
TINGO stays **one marketplace with one cart**. Each vendor gets a branded page (`/vendors/[slug]`, later
`<slug>.tingo.store`). Organization members switch between their vendors, one at a time. The super admin has no
switcher: they run the platform screens and can **act as any vendor** (masquerade), with a banner, an exit and an
audit log.

Not changing: cart, checkout, order split per vendor, coupons, auth, emails, deploy stack.

## Decisions (confirmed by the owner)
| Topic | Decision |
|---|---|
| Masquerade target | Act as the **vendor** (owner rights for that vendor), not as a specific user |
| Masquerade rights | Full access; every change written to the audit log |
| Cart on vendor pages | One shared marketplace cart; checkout on tingo.store |
| Switcher | One vendor at a time; lists every vendor of every organization the user belongs to |
| Super admin home | Platform screens + read-only all-orders / all-products lists with a vendor filter + "Act as" |
| Staff access | Role stays per organization; members reach all vendors of their organizations |
| Vendor page | Logo, banner, description, location, dispatch time, then its active products (filter, sort) |
| Subdomains | Phase 2 (path first) |
| Platform lists | Read-only; changes go through masquerade |
| Vendor profile editors | Owners and staff; members stay owner-only |
| Images | Links for now; uploads via S3/MinIO in phase 3 |
| Masquerade duration | Max 2 hours; Exit and sign-out end it at once |
| Directory | `/vendors` lists vendors |
| Vendor page products | Active only |
| Super admin on vendor screens | Directly as TINGO admin, every change audited (changed after phase 1 at the user's request); "Act as" remains for seeing the vendor's own view |

## Rules
- Admin vendor routes: `/admin/vendors/:vendor/...`. `requireVendor` allows a member of the vendor's organization,
  or a super admin whose session is acting as exactly that vendor. Anyone else gets 404.
- Masquerade state lives on the server session (`sessions.acting_vendor_id`, `acting_started_at`), never in the browser.
- While acting: owner rights in that vendor; `/admin/platform/*` answers 403 `acting_as_vendor` until exit.
- Every non-GET request made while acting writes an `admin_audit` row (actor, vendor, method, path, status, target).
  Start and exit are audited too.
- Platform-only vendor settings (commission, COD, active, notification email) stay on the platform screens.
- Storefront vendor pages show active products of active vendors only.

## Phase 1 tasks (one agent run each; each ends with `make check` green and a commit)
| # | Task | After | Done when |
|---|---|---|---|
| 1 | Admin works inside one vendor | — | Routes under `/admin/vendors/:vendor`; orders/products filtered by vendor; product create uses the current vendor; members are the vendor's organization's; switcher grouped by organization; a member of another org gets 404 |
| 2 | Masquerade + audit log | 1 | Act as / Exit; banner; platform locked while acting; 2 h limit; audit rows for every change; non-super-admins can't start it (404); audit page |
| 3 | Platform-wide orders and products | 1 | Read-only lists across vendors with vendor filter; rows link to Act as |
| 4 | Vendor pages | — | Profile fields + editor (owner, staff); `GET /store/vendors`, `/store/vendors/:slug`, vendor filter on products; `/vendors`, `/vendors/[slug]`; Sold by links; phone layout |
| 5 | Docs, full smoke test, PR | 1–4 | PLAN/README updated; Playwright through every flow (desktop + phone); PR with screenshots; CI green |

Migrations: task 2 → `00004_masquerade.sql`, task 4 → `00005_vendor_profile.sql`.

## Phase 2 — vendor subdomains
**Replaced by [plan M](M-vendor-sites.md)** (Dec 2026): each vendor domain has its own guest cart and checkout, with no shared cookies.
The original idea, for reference:
- `<slug>.tingo.store` serves the vendor page (Next proxy rewrites by host); product, cart and checkout links go to tingo.store.
- Session + cart cookies on `.tingo.store` (`COOKIE_DOMAIN`); Origin check accepts active vendor subdomains.
- Wildcard certificate: Caddy built with the DNS provider plugin; owner adds `*.tingo.store` DNS and a DNS API token in the server `.env`.

## Phase 3 — uploads (S3 or MinIO)
- One S3-compatible storage module; switching is configuration: `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_REGION`,
  keys, `STORAGE_PATH_STYLE=true` for MinIO.
- Admin uploads go straight to the bucket with short-lived signed URLs; logos, banners and product images accept
  uploads; existing image links keep working. MinIO in local and optional self-hosted Compose; tests run against MinIO.
