# TINGO — instructions for AI sessions

**`docs/` is the source of truth.** Start at `docs/README.md`.
1. Before any feature: read the `docs/system/*.md` pages it touches, then write `docs/plans/<X>.md` from
   `docs/plans/_template.md` (decisions, Mermaid diagrams, schema, API, UI, tests). No code until it is approved.
2. When the feature is built: update every `docs/system/*.md` it changed (and its "Verified against" line), mark the
   plan done, update `docs/PLAN.md`. Code and docs ship in the same PR; without the docs the work is not done.
3. If code and docs disagree, fix one of them in the same PR.

`docs/PLAN.md` is the checklist of what is done and what is next.

## Architecture
- `web/` Next.js 16 storefront. Pages/components only call `web/lib/api.ts`. Two root layouts: `app/(tingo)` and `app/(vendor)`.
  `web/lib/types.ts` is the **API contract**: the Go API must return exactly these shapes (snake_case JSON).
  Next 16 differs from older versions — check `web/node_modules/next/dist/docs/` before using an API.
- `backend/` Go + Echo + sqlc + Postgres. Schema in `backend/db/migrations`, SQL in `backend/db/queries`,
  generated code in `backend/internal/db` (never edit by hand; run `sqlc generate`).

## Rules
- Money is integer minor units (`bigint` / `number`) of the vendor's or the order's currency (USD cents, NPR paisa). Never
  floats, never added up across currencies; format with `cart.Money(cents, currency)` / `money(cents, currency)`.
- The server is the single source of truth for the cart: every cart endpoint returns the full recalculated cart.
  Only the cart calculator computes totals.
- Stock and coupon usage change only through conditional UPDATEs inside the checkout transaction
  (`... WHERE stock >= qty`, `... WHERE used_count < max_uses`). The one exception: cancelling a vendor order
  restocks its items, inside a transaction that first locks the vendor order row (so it restocks once). Admin stock edits
  apply a delta (`AdjustVariantStock ... WHERE stock + delta >= 0`), never an absolute value.
- Emails go through the `outbox` table, written in the same transaction as the order. Send only to addresses that are set.
- Admin queries are always scoped to one vendor. Vendor screens live under `/admin/vendors/:vendor/...`;
  `requireVendor` checks access (members of the vendor's org, and super admins), and a vendor the caller cannot see answers 404.
  Queries there filter by `vendor_id`, never by org alone; products are always created for the vendor in the path.
- Super admins open every vendor's screens directly (owner rights), or act as a vendor to see its own view (masquerade:
  state on the server session, max 2 h, `auth.CurrentActing`; while acting, `/admin/platform/*` answers 403). Every
  non-GET request by a super admin is written to `admin_audit` by `auditSuperAdmin`; keep new admin routes inside the
  `adm` group so they stay audited.
- Auth is built in (`backend/internal/auth`): argon2id passwords, sessions in Postgres (cookie `tingo_session`, only the
  token's SHA-256 stored). Use `auth.RequireUser` / `auth.CurrentUser`; never trust user ids from the request body.
- Unsafe requests must come from the hostname they call, or from `STORE_URL`/`CORS_ORIGIN` (Origin check in `server.sameOrigin`);
  keep it when adding routes. Never allow `*.yangla.store`: one vendor site could then act on TINGO.
  Only `/v1` is outside it: other websites call it with a key, and it never reads the session (`backend/internal/apiclient`).
- `/v1` answers are a promise to other websites (`docs/integration.md`): add fields, never rename or remove one. It runs the
  `/store` handlers, so this counts for the product, cart and order shapes in `web/lib/types.ts` too.
- Password/invite links are created by the worker at send time; never put a token in the outbox.
- The password-less dev sign-in exists only with `DEV_LOGIN=true` (on in `tingo dev`). Never enable it in production;
  with `APP_ENV=production` the API refuses to start (see `config.Validate`). New settings that could be unsafe in
  production get a check there.
- Deployment lives in `deploy/` (Compose + Caddy) and `docs/DEPLOY.md`. Pages and `/api` must stay on one origin.
- Lists: every admin list uses `httpx.ParseList` (page, per_page ≤ 100, allow-listed `sort`, `q`) and answers
  `{items,total,page,per_page,sort}`; SQL sorts with a CASE per direction and ends with an `id` tie-breaker. The page bar
  (`Pagination`) is under every list with rows. The pool plans each query with its real values (`plan_cache_mode`), which these
  optional-filter queries need.
- Design: everything TINGO owns is built from the OA design system, `docs/system/design.md` (rules, themes, components).
  - Before any task that touches `web/`, compare the artifact with `docs/design/manifest.json` as that page says. A new or
    changed component is pulled into `web/components/ds/` first.
  - Screens use `components/ds` only: no native controls or tables, no `confirm()`, no one-off colours. ESLint refuses them; an
    exception needs a reason on its line. Not in `ds` yet? Take it from the artifact, add it there and to `/design`.
  - The repo is public, the artifact is not: never commit its files, its text or its share link.
  - Vendor shops (`app/(vendor)`, `components/vendor-themes`, `styles/vendor-themes.css`) keep their own look. TINGO and they share
    only `ds`, cart, checkout, the order page and `LoadMore`; no other imports between them.
- Admin web: reads go through TanStack Query (`adminKeys`), tables through `DataTable` (TanStack Table), list state lives
  in the URL (`useListParams`). After a write, invalidate the affected keys.

## Commands
- Web: `cd web && npm run lint && npm test && npx tsc --noEmit && npm run build`
- Backend: `cd backend && sqlc generate && go vet ./... && go test ./...`
