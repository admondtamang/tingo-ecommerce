# Lists: paging, sorting, filters, search

Every admin list, and the products, vendors and orders in the shops, use one contract (decided in [plans/F-lists-search.md](../plans/F-lists-search.md)).

## Request (`httpx.ParseList`)
| Param | Rule |
|---|---|
| `page` | ≥ 1, default 1 |
| `per_page` | default 25 (admin), 24 (vendors, a customer's orders), 50 (products, as `/v1` promises); max 100 (clamped) |
| `sort` | `field` or `-field`; allow-listed per endpoint, unknown → 422 |
| `q` | trimmed, ≤ 100 chars, `% _ \\` escaped; matched with `ILIKE` backed by `pg_trgm` GIN indexes (00006). Orders also match a whole phone number, however it is typed: last 10 digits, `orders_phone_idx` (00017) |
| filters | typed (uuid, enum, bool, date); bad values → 422 |

## Response
`{items, total, page, per_page, sort}`. Vendor and platform orders add `counts` (per status).

| Exception | How |
|---|---|
| Audit log | No sort: always newest first. A new entry moves the others down, so going to the next page can show a row twice, never skip one |
| Categories, a vendor's members | The API sends the whole list (it also fills menus, and is short); `usePagedRows` cuts it into pages in the browser |

## SQL pattern
- Sort: one `CASE` per direction plus an `id` tie-breaker, so offset pages never repeat or skip rows.
- Sorting by `price` or `total` groups by currency first (NPR, then USD), then by amount: Rs 1,200 is not more than $74.
  Products use `products.currency`, orders `orders.currency`. Other sorts ignore the currency. The shops' product list puts
  dollars first instead, in both directions.
- Optional filters: `(sqlc.narg(x) IS NULL OR col = sqlc.narg(x))`. The pool sets `plan_cache_mode=force_custom_plan`
  so Postgres plans each call with its real values (`internal/database`).

## Admin web
```mermaid
flowchart LR
    URL[URL ?page&sort&q&filters] -- useListParams --> Q[TanStack Query<br/>adminKeys.*]
    Q -- api.ts --> API[(GET list)]
    Q --> T[DataTable - TanStack Table<br/>manual sorting, phone cards]
    T -- sort / page / filter --> URL
    W[Any write] -- invalidate adminKeys --> Q
```
| Part | Where |
|---|---|
| `DataTable` (loading, empty, error with "Try again", phone cards, pinned columns), `Pagination` | `components/ds/data-table.tsx` |
| `TableToolbar`, `SearchInput`, `FilterSelect` (a search box above 20 options) | `components/ds/table-toolbar.tsx` |
| `DateRangeFilter`: one filter for `from` and `to` | `components/ds/date-picker.tsx` |
| `useListParams` (URL state), `ListBox`, `SortSelect` (phones), `usePlatformList`, `usePagedRows` (a list the API sends whole) | `components/admin/list/use-list-params.ts`, `components/admin/common.tsx` |

`Pagination` is under every list that has rows, also when they fit on one page. With more pages, pressing the count
("26–50 of 193") opens the list of pages; typing a number finds one. It offers the first 500 pages. A page past the end (its
last row was deleted, an old link) says "0 of 25" and Previous leads back to the last page.

Paging, sort and filters `router.push` (Back works); search-only changes replace. Any change other than the page resets
to page 1.

## Shops: more while scrolling
The first page comes from the server, the next ones from the browser (`/api/store/…`), 24 at a time.

```mermaid
stateDiagram-v2
    [*] --> waiting
    waiting --> loading: 800 px before the end, or "Show more"
    loading --> waiting: more left
    loading --> paused: 4 loads by itself (120 rows)
    paused --> loading: "Show more"
    loading --> failed: no answer
    failed --> loading: "Try again"
    loading --> done: "No more products"
```
Text: waiting → loading → waiting, until all are shown; after 4 loads by itself it waits for a press; a failed load waits for "Try again".

| Part | Where |
|---|---|
| `useLoadMore`: the states above. Leaves out rows it already has; asks for a page once; drops an answer for a list that is no longer shown | `web/lib/use-load-more.ts` |
| `LoadMore` (count, "Show more", "Try again"), `FromStart` (above a list opened at `?page=2`) | `web/components/load-more.tsx` |
| Category, sort and page in the address; what it does not know is left out | `web/lib/shop.ts` |
| `useShop`: both together, for TINGO's grid and both vendor themes | `web/lib/use-shop.ts` |
| Vendors, a customer's orders | `web/components/vendor-directory.tsx`, `OrderList` in `account/account-view.tsx` |

- Going back shows the same products at the same place, because Next keeps the page (`cacheComponents`). After a reload the
  list starts at 24 again.
- "Show more" is a link to `?page=2` for search engines and new tabs. Without JavaScript the shops show no products at all:
  they stream in after the page's frame (they did before, too).
- A product hidden while someone scrolls moves the rest up by one, so one product can be missed until the next visit.

## Known gaps
At 50k products / 200k orders some sorts still exceed 50 ms (orders default 66–76 ms, deep pages/total sort 100–130 ms,
product sorts by title/price/stock 350–410 ms). Fixes are listed in the F plan §6. The shops
have no search box and no price or size filter (F6).

Date filters are days in UTC, in the API too: "Today" in Nepal starts at 05:45, so earlier orders count as yesterday's.

Verified against: branch `v-shop-scrolling`, 2026-12-29 (shops); `v-pagination`, same day (admin web, audit log); `main` @ 72155b4; currency sort `o-vendor-currency` @ O3; phone search `r-order-history`, 2026-12-29
