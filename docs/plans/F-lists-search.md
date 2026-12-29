# F — Lists: pagination, sorting, filters, search (tech-lead review + plan)

Status: **approved, in progress.** F1–F5 and F8 done (API + admin web on TanStack Query/Table). F9 found work left (below). F7 and the paging of F6 are built in [plan V](V-pagination.md); search and price filters stay open. The audit log got numbered pages there too, instead of the keyset feed described below. Builds on PR #8 (`e-admin-users`).

## 1. Review: what we have today

| Endpoint | Paging | Sort | Filters | Search | Problem |
|---|---|---|---|---|---|
| `GET /store/products` | none (all rows) | fixed `created_at` (UI sorts client-side) | category, vendor | **none** | Fine at 12 products; at 5k it ships the whole catalog on every page load. No storefront search at all. |
| `GET /store/vendors` | none | name | — | — | OK for now (tens of vendors). |
| `GET /store/account/orders` | `LIMIT 50`, no next page | newest | — | — | Customers with >50 orders can't see older ones. |
| `GET /admin/vendors/:v/orders` | offset, `page` param | fixed newest | status | number, name, email | **Bug: the UI never sends `page`**, so only the newest 50 are reachable. No total for the current filter (counts ignore `q`). |
| `GET /admin/vendors/:v/products` | none | fixed `updated_at` | status (API only) | title | Unbounded; status filter not in the UI. |
| `GET /admin/platform/orders` | offset (same UI bug) | fixed | vendor, status | same as above | Same paging bug. |
| `GET /admin/platform/products` | **silent `LIMIT 500`** | fixed | vendor, status | title | Rows past 500 vanish with no hint. |
| `GET /admin/platform/users` | offset + total ✅ | fixed | kind | name, email | Closest to the target shape. |
| `GET /admin/platform/audit` | **`LIMIT 200`**, no paging | newest | vendor | — | Older entries unreachable; no date, actor or action filter. |
| orgs, vendors, coupons, categories, members | none | fixed | — | — | Small tables; need search and paging once they grow (vendors, coupons first). |

Cross-cutting findings:
1. **No shared list contract.** Response shapes differ: bare arrays, `{orders, counts}`, `{users, total, page, per_page}`. Every screen reinvents paging.
2. **No server-side sorting** anywhere. Sort is either fixed or done in the browser on a partial list, which is wrong once results are paged.
3. **Search is `ILIKE '%q%'` with no index**, so every search is a sequential scan. `%` and `_` in the query act as wildcards (no escaping), and `q` has no length limit.
4. **Filters live only in React state.** Reload, back button and shared links all lose them.
5. **Unstable ordering:** some `ORDER BY` clauses have no unique tie-breaker, so offset pages can repeat or skip rows.
6. **Missing indexes** for the filters we do have, e.g. `vendor_orders (vendor_id, status, created_at)` and `products (vendor_id, updated_at)`.

## 2. Standards (to adopt everywhere)

**Request.** One parser in `internal/httpx/list.go`:

| Param | Rule |
|---|---|
| `page` | ≥ 1, default 1 |
| `per_page` | default 25 for admin and 24 for the store; max 100; above 100 is clamped |
| `sort` | `field` or `-field` (descending), **allow-list per endpoint**; unknown field → 422 |
| `q` | trimmed, max 100 chars, `%` `_` `\` escaped before `ILIKE … ESCAPE '\'` |
| filters | typed and validated (uuid, enum, cents, date); unknown enum → 422 |

**Response.** One envelope for every list:
```json
{ "items": [...], "total": 132, "page": 2, "per_page": 25, "sort": "-created_at" }
```
Lists may add extra fields; for example, orders keeps `counts` for the status chips. Counts follow the current `q` and filters, except the status filter itself.

**SQL patterns (sqlc-safe, no string-built SQL).**
- Sort through an allow-listed `CASE` per direction, always ending in `id` as a tie-breaker:
  ```sql
  ORDER BY
    CASE WHEN @sort::text = 'created_at'  THEN vo.created_at END ASC,
    CASE WHEN @sort::text = '-created_at' THEN vo.created_at END DESC,
    CASE WHEN @sort::text = 'total'       THEN vo.total_cents END ASC,
    CASE WHEN @sort::text = '-total'      THEN vo.total_cents END DESC,
    vo.id DESC
  LIMIT @lim OFFSET @off;
  ```
- Totals come from `count(*) OVER ()` in the same query: one round trip, and the total matches the filters exactly.
- **Offset paging** for admin tables, which a human pages through and where totals matter.
- **Keyset paging** (`WHERE (created_at, id) < (@after_ts, @after_id)`) for append-only or very large feeds: the audit log and storefront "Load more". These return `next_cursor` instead of `total`.

**Search.**
- `pg_trgm` GIN indexes on the columns we `ILIKE`: products title, orders number, customer name and email, users name and email.
- Storefront search also matches vendor name and category name.
- Full-text search with ranking can come later, if trigram search isn't good enough.

**UI.**
- Filters, sort, page and `q` live in the URL (`useSearchParams` + `router.replace`), so reload, back and shared links keep them.
- Shared `<Pagination>` (first, prev, next, "page X of Y", total), `<SortSelect>` and sortable table headers (`aria-sort`).
- Search box debounced at 250 ms (already the case).
- Changing a filter resets to page 1, and the empty state says why it's empty ("No orders matching …").
- Phones keep their card lists and use the same pager.

## 3. Plan (each step is its own commit; `make check` and a Playwright run before each)

| # | Task | Notes |
|---|---|---|
| F1 | `httpx.ParseList` + `httpx.ListResponse` + `EscapeLike`; tests | Shared contract. No behaviour change yet. |
| F2 | Migration `00006_list_indexes`: `pg_trgm`; trigram GIN on products.title, orders.number/customer_name/email, users.email/name; btree `vendor_orders (vendor_id, status, created_at DESC, id)`, `products (vendor_id, updated_at DESC, id)`, `admin_audit (actor_id, created_at DESC)` | `CREATE INDEX CONCURRENTLY` is not possible inside goose transactions; fine at our size. Note it in DEPLOY.md for large data. |
| F3 | Orders (vendor + platform): envelope, `sort` (`created_at`, `total`, `number`, `status`), filtered totals, date range `from`/`to` | Fixes the "only newest 50" bug in the UI. |
| F4 | Products (vendor + platform): paging, `sort` (`updated_at`, `title`, `price`, `stock`), status filter in the UI, category filter; drop the silent 500 cap | |
| F5 | Platform lists: users (`sort` name, email, created), vendors and coupons (paging + `q` + active filter), audit (keyset "Load more" + actor, action and date filters) | Removes the audit 200-row gap. |
| F6 | Storefront: server-side `q`, `sort` (newest, price ↑↓, name), filters (category, vendor, price min/max, size, in stock), 24 per page with "Load more"; state in the URL; result counts | The client-side sort goes away. Keep Cache Components caching per query string. |
| F7 | Customer order history: paging (keyset) | |
| F8 | Web: TanStack Query provider + query keys; TanStack Table `<DataTable>`; shared `<Pagination>`, `<SortSelect>`, URL-state hook `useListParams()`; move every admin table to it | |
| F9 | Perf check: `make bench-seed` (e.g. 50k products, 200k orders, 20k users) + `EXPLAIN ANALYZE` on each list query; target < 50 ms p95 locally | Gate before merge. |
| F10 | Docs (CLAUDE.md rule: "every list uses httpx.ParseList, allow-listed sort, id tie-breaker"), PLAN.md, screenshots, PR | |

Estimated size: F1–F5 and F8 are backend plus admin (about one PR). F6–F7 are the storefront (a second PR). F9 runs on both.

## 4. Decisions (approved)

1. **Response shape:** every paged list answers `{items, total, page, per_page, sort}` (the audit feed: `{items, next_cursor}`).
2. **Storefront:** "Load more" for people plus numbered `?page=` links for crawlers, and a **search box** in the header.
3. **Search engine:** Postgres `pg_trgm`.
4. **Page sizes:** 25 (admin) / 24 (store), max 100.
5. **Web data layer:** **TanStack Query** (React Query v5) for all client fetching and mutations: query keys per list and
   params, `placeholderData: keepPreviousData` while paging, invalidation after changes, one global 401 → sign-in handler.
6. **Tables:** **TanStack Table** (React Table v8), headless, with manual (server-side) pagination and sorting; one
   shared `<DataTable>` renders the desktop table, phones keep their card lists.

## 5. Other practices reviewed (not lists; tracked for later)

- 404 pages answer HTTP 200 (known gap): fix with F6, since the storefront routes are reworked there.
- Rate-limit `q` on the storefront (cheap abuse vector once search exists): reuse the existing auth limiter.
- CSV export for orders (vendors will ask): offset paging + streaming, after F3.

## 6. F9 results so far (bench DB: 50k products, 200k orders, 20k users; best of 8 over HTTP)

Done:
- `plan_cache_mode=force_custom_plan` on the pool (`database.Connect`). pgx prepares statements, and after 5 runs
  Postgres may switch to a generic plan that keeps every `(@x IS NULL OR ...)` branch and the CASE sort.
  Searches went from 230–500 ms to 9–15 ms.

Still over the 50 ms target (to do before merge):
| List | Now | Cause | Fix |
|---|---|---|---|
| Vendor/platform orders, default | 66–76 ms | Two counts (total + by status), each joining `orders` | One count: total = sum of the status counts (or the selected status). Join `orders` only inside `EXISTS` when `q` is set. |
| Orders deep page (`page=400`), sort by total/customer | 100–130 ms | Item counts and joins run for every skipped row; no index for total | Two-phase: pick the page's ids with only the sort keys, then decorate 25 rows. |
| Products sort title/price/stock, platform products | 350–410 ms | `LATERAL` stock sum and category names run for all 42k candidate rows | Two-phase as above; stock sum only when sorting by stock. |
