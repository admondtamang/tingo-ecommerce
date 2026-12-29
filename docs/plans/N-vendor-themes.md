# N — Vendor themes

Status: **built** (N1–N5; design approved by the owner on 2026-12-28). Live since 2026-12-29, with Yangla on Gallery, except the picker (N4), which goes live with the merge of `n-theme-picker`
Since plan [U](U-design-system.md) the files have moved: themes are in `web/components/vendor-themes/` and `web/styles/vendor-themes.css`, and the attribute is `data-vendor-theme`
Touches: [web](../system/web.md), [data-model](../system/data-model.md), [api](../system/api.md)

**TL;DR** — A vendor picks a theme for its own shop (`<slug>.yangla.store`) on **Admin → Store page**. Two themes: *Classic* (today's
look, the default) and *Gallery* (new, made for Yangla Clothing, reference: namawell.com). A theme changes the header, home page,
product page and footer, plus colours, fonts and corners everywhere, cart and checkout included. TINGO itself does not change.
One column on `vendors`, one optional field on an existing endpoint.
Checked against: commit `9d0e3af`, the live shop and the reference site on 2026-12-28.

## Goal
Each vendor's shop feels like that vendor's brand, not TINGO with another name on top.

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | What a theme is | Its own header, home, product page and footer, plus a set of colour, font and corner tokens. Rejected: tokens only (shops would still look alike); a page builder (far more than asked) |
| 2 | Where it applies | The vendor's own site only. `/vendors/<slug>` on TINGO keeps TINGO's look |
| 3 | Who picks | The vendor's owners and staff, where they already edit logo and banner |
| 4 | Storage | `vendors.theme`, text with a CHECK, like `dispatch_sla`. A new theme needs a migration and its components |
| 5 | Default | `classic`, so no shop changes until its vendor picks |
| 6 | Options inside a theme | None. The vendor's own photos and words make the difference |
| 7 | Cart, checkout, order page | Same components as today, restyled by the tokens: one checkout to test |
| 8 | Photos | Gallery must look good with plain product shots. Its opening uses the banner and the newest products' photos, three at most |
| 9 | Headline | The first sentence of the vendor's About text (at most 90 characters; otherwise the vendor's name). No new field |

## Design

```mermaid
flowchart LR
    owner[Vendor: Store page] -->|"PUT profile {theme}"| api[Go API] --> db[(vendors.theme)]
    shopper[Shopper on slug.yangla.store] --> layout["site/[vendor]/layout: data-theme"]
    layout --> tokens["globals.css: [data-theme] tokens"] --> shared[Cart, checkout, order]
    layout --> page{theme}
    page -->|classic| classic[SiteHeader, VendorShop, ProductDetails]
    page -->|gallery| gallery[GalleryHeader, GalleryHome, GalleryProduct, GalleryFooter]
    db --> layout
```
Edges: Store page → API → `vendors.theme`; the site layout reads the theme and sets `data-theme`; tokens restyle the shared pages;
home, product, header and footer are chosen by theme.

### Gallery
| Part | Choice |
|---|---|
| Colours | White `#ffffff`; photo grey `#f2f2f0`; slate ink `#2f3437`; quiet ink `#5a6266`; hairline `#d9dbda`; madder red `#7e2235` for actions and the footer |
| Type | Headlines: Hepta Slab, very light and large. Everything else, prices included: Figtree |
| Shape | Photos and panels square, buttons and size choices fully round |
| Home | Three photos side by side; headline left, "Shop all" right; centred intro with the facts; category pills; first product large, the rest around it with no boxes |
| Memorable part | The three-photo opening over the light slab headline. The rest stays quiet |

### Schema (migration 00013)
`ALTER TABLE vendors ADD COLUMN theme text NOT NULL DEFAULT 'classic' CHECK (theme IN ('classic', 'gallery'))`. Down drops it.
The old code keeps working with the column, so migrate first, then deploy.

### API
- `GET /store/vendors/:slug` also returns `theme`.
- `PUT /admin/vendors/:vendor/profile` accepts `theme`. Left out, the theme stays as it is. Unknown value: 422 on `theme`.

### Web
| File | Change |
|---|---|
| `app/globals.css` | `@theme inline` → `@theme`, so utilities read variables a theme can override; `[data-theme="gallery"]` tokens |
| `app/site/[vendor]/layout.tsx` | Sets `data-theme` and the theme's fonts |
| `app/site/[vendor]/page.tsx`, `products/[slug]/page.tsx`, `vendor-header.tsx` | Choose by theme |
| `components/gallery/*` (new) | Header, home, product, footer |
| `components/admin/store-page-view.tsx` | Theme picker with a picture of each, and a link to the vendor's shop |

## Not in scope
- Per-vendor colours or fonts, moving sections around, more than two themes.
- Real photos and a logo for Yangla. Four of its six demo photos do not match the product (the Mountain Graphic Tee shows trousers).
- Themes on TINGO, in emails or in the admin.

## Tests
- Go, real Postgres: theme saved and returned by the store API; left out keeps it; unknown value refused; default `classic`.
- Browser, desktop and phone: the plan M checks (T1–T7) on a Gallery shop and on a Classic shop.
- Classic pages look the same before and after (screenshot comparison).
- Picking a theme on the Store page changes the shop.
- Text contrast of the Gallery colours is at least 4.5:1.

Results, 2026-12-29: the Go test passes. Picking a theme changes the shop at once and nothing else. The lowest contrast is 4.79:1.
Gallery also holds for shops without photos of their own (home, product, cart; desktop and 390 px), after a fix for one or two
photos. **No record of the before/after screenshot comparison of Classic**, nor of T1–T7 as a whole on a Gallery shop.

## Steps
N1 API → N2 tokens and site layout → N3 Gallery pages → N4 picker → N5 checks and docs → N6 go live (migrate, deploy, pick Gallery for Yangla)

## Docs to update when done
- [x] docs/system/web.md, data-model.md, api.md
- [x] PLAN.md row
