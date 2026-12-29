# V — Pages in every admin list, endless scrolling in the shops

Status: **built**, approved 2026-12-29 (release 1: branch `v-pagination`, release 2: `v-shop-scrolling`)
Touches: [lists](../system/lists.md), [api](../system/api.md), [web](../system/web.md), [design](../system/design.md)

**TL;DR** — Every admin list gets a page bar that is always visible. Most lists already have one, but it hides while everything fits on
one page, which today is always. The audit log, categories and a vendor's own members get one for the first time. In the shops,
products, vendors and a customer's orders load 24 at a time while scrolling. No migration. Two releases: admin, then shops.
Replaces F6 (without the search box) and F7 of [plan F](F-lists-search.md).
Checked against: `main` @ `920f0da`; the live store (10 products), 2026-12-29; design artifact `1798545880-d01c` (unchanged).

## Goal
Nobody meets a list that ends without saying so, or a shop page that ships its whole catalog.

## Today
| List | Now | After |
|---|---|---|
| Orders, products, organizations, vendors, members (all users), coupons, developer settings | 25 per page, but the bar is hidden up to 25 rows (`data-table.tsx:351`) | Bar always there |
| Audit log | "Load older entries", 50 at a time, no total | Page bar with a total |
| Categories; a vendor's own members | Everything at once | Page bar, 25 per page |
| TINGO home, `/vendors/[slug]`, both vendor themes | The whole catalog in one answer; filter and sort in the browser | 24, then more while scrolling |
| `/vendors` | All vendors | 24, then more while scrolling |
| Account → Orders | The newest 50; older ones can't be reached | 24, then more while scrolling |

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | Page bar | Shown whenever a list has rows: "1–20 of 20", rows per page, previous, next. As the design system asks, pressing the count opens the list of pages. `shortcut:` it offers the first 500 pages |
| 2 | Audit log | Numbered pages like every other list, instead of the cursor. New entries push rows down a page, so a row can show twice while paging back; none is skipped |
| 3 | Categories, a vendor's members | Paged in the browser. Categories need every row anyway, to show the tree; members are a handful. No API change |
| 4 | Endless scrolling | The server renders the first 24, so the page is quick and search engines see it. The browser adds the next 24 shortly before the end |
| 5 | It pauses | After 4 loads by itself (120 products) a "Show more" button continues it. Otherwise nobody reaches the photos and footer below the Gallery grid |
| 6 | "Show more" is a link | To `?page=2`, for search engines, the keyboard and new tabs. *Found while building:* without JavaScript the shops show no products, before this plan too, because they stream in after the page's frame. Not changed here |
| 7 | Category and sort | In the URL and done by the API, because the browser no longer has all products. Links can be shared, Back works |
| 8 | "Newest" | **Shows the oldest first today** (`catalog.sql`, `ListStoreProducts`). It will really be newest first, which changes the order of the home page |
| 9 | Price sort | As now: dollars first, then by amount |
| 10 | Subcategories | "Tops" will include products that are only in a subcategory of Tops. The API does that already, the browser filter did not |

### Options for the shops
| Option | For | Against |
|---|---|---|
| **A. First page from the server, the rest from the API** (chosen) | Quick at any size; `/v1/products` already pages this way | Filter and sort take a request |
| B. Keep loading everything, show it bit by bit | No API change, enough for 10 products | Still ships the whole catalog; only looks like paging |
| C. Everything in the browser, with TanStack Query | Less code of our own | Empty page for search engines; a library more in the shop |

## Design
```mermaid
sequenceDiagram
    participant S as Shopper
    participant W as Next server
    participant A as Go API
    S->>W: /?category=tops&sort=price
    W->>A: GET /store/products?page=1&per_page=24&category=tops&sort=price
    A-->>W: {items, total: 60, page, per_page, sort}
    W-->>S: 24 products in the HTML
    Note over S: scrolls near the end
    S->>A: GET /api/store/products?page=2&…
    A-->>S: 24 more, products already shown are left out
    S->>A: page=3 (12 left) → the end
```

```mermaid
stateDiagram-v2
    [*] --> waiting
    waiting --> loading: near the end, or "Show more"
    loading --> waiting: more left
    loading --> paused: 4 loads by itself
    paused --> loading: "Show more"
    loading --> failed: no answer
    failed --> loading: "Try again"
    loading --> done: all shown
```

### Schema
None.

### API
| Route | Before | After |
|---|---|---|
| `GET /store/products` | `[…]`, everything | The handler `/v1/products` already uses: `{items, total, page, per_page, sort}`. New sorts `price`, `-price` |
| `GET /v1/products` | Paged | Same shape and defaults; the two new sorts come with it |
| `GET /store/categories`, `/v1/categories` | The tree | Same; new optional `?vendor=`: only categories that vendor sells in |
| `GET /store/vendors` | `[…]` | Paged envelope |
| `GET /v1/vendors` | `[…]` | **Unchanged**: other websites rely on it |
| `GET /store/account/orders` | `[…]`, newest 50 | Paged envelope, all orders |
| `GET /admin/platform/audit` | `{items, next_cursor}` | `{items, total, page, per_page, sort}`; `cursor` goes away |

Errors as in every list: a wrong `page` or `sort` is a 422 with the field. The web app only passes on sorts it knows, so a mistyped
address shows the first page, not an error.

### Web
| Part | What |
|---|---|
| `components/ds/data-table.tsx` | Page bar as in decision 1 |
| `lib/use-load-more.ts` (new) | The states above; leaves out rows it already has. Used by all five lists |
| `components/load-more.tsx` (new) | "Show more", loading, "Try again"; tells screen readers how many were added |
| `lib/shop.ts`, `lib/use-shop.ts` | Replace `lib/use-product-filter.ts`: the address, the sort options and the links |
| `storefront.tsx`, `classic/shop.tsx`, `gallery/shop.tsx`, `vendors/page.tsx`, `account-view.tsx` | Use both; each theme keeps its own look |
| `audit-view.tsx`, `categories-view.tsx`, `members-view.tsx` | Page bar |

Gallery picks its layout from the total, not from what is loaded, so the grid does not jump when more arrives.

### Pages opened before the release
An account page left open shows an empty Orders box until it is reloaded; an open audit log loses its "Load older entries" button.
Nothing can be saved wrongly from either.

## Not in scope
- A search box in the shops (F6), price and size filters.
- Remembering the rows per page from one table to the next.
- The slow sorts at 50,000 products (plan F, section 6).
- The vendor filter in admin lists, which offers the first 100 vendors.

## Tests
| What | How | Passes when |
|---|---|---|
| Nothing lost between pages | Go, real Postgres: 60 products with equal prices and two currencies, every sort | Every product exactly once |
| Categories | Go: parent, subcategory, `?vendor=` | Subcategory products found; only sold categories offered |
| `/v1` unchanged | The existing tests, untouched | Pass |
| Account orders | Go: 55 orders, and another customer's | All 55 reachable, none of the other's |
| Audit log | Go: total with each filter | Total equals the rows |
| Endless scrolling | Browser, 60 products, 1440 and 390 px, all three looks | 60 shown once each; pause; failed request, then "Try again"; keyboard only |
| Back | Browser: open product 40, go back | Same place, same products |
| Search engines | Fetch each page and follow its "Show more" link | The links lead through all products |
| Admin | Browser: every list with 0, 1, 25, 26 and 60 rows | Bar right each time |

## Steps
| Step | Content | Release |
|---|---|---|
| V1 ✓ | Page bar always there, with its list of pages | 1 |
| V2 ✓ | Audit log, categories, a vendor's members | 1 |
| V3 ✓ | `/store/products`, `/store/categories?vendor=`; endless scrolling on TINGO and both themes | 2 |
| V4 ✓ | `/vendors`, account orders | 2 |

Each release is committed, and its pull request opened, before the next one starts.

## Docs to update when done
- [x] docs/system/lists.md, api.md, web.md, design.md, docs/integration.md (new sorts)
- [x] CLAUDE.md: the audit log is no longer a cursor feed
- [x] plans/F-lists-search.md: F6 and F7 point here
- [x] PLAN.md row
