# Web app (`web/`)

Next.js 16 (App Router, Cache Components), React 19, Tailwind v4. What the screens are built from: [design.md](design.md).

```mermaid
flowchart TD
    subgraph store[Storefront - AccountProvider + CartProvider]
        home["/ (storefront)"] --> pdp["/products/[slug]"]
        vendors["/vendors, /vendors/[slug]"] --> pdp
        pdp --> cart["/cart"] --> checkout["/checkout"] --> order["/orders/[number]"]
        account["/account, /account/login, /account/register"]
        reset["/forgot-password, /reset-password"]
    end
    subgraph vsite["Vendor site (own hostname) - app/(vendor)/site/[vendor]"]
        vhome["/ (vendor page)"] --> vpdp["/products/[slug]"] --> vcart["/cart"] --> vcheckout["/checkout"] --> vorder["/orders/[number]"]
    end
    subgraph admin[Admin - AdminQueryProvider]
        alogin["/admin/login"]
        vorders["/admin/orders, /orders/[id]"]
        vproducts["/admin/products, /new, /[id]"]
        store_page["/admin/store-page (+ currency, shipping)"]
        members["/admin/members"]
        platform["/admin/platform: orders, products, orgs, vendors,<br/>coupons, categories, users, audit, shipping, developers,<br/>v/[vendor]/orders|products|members"]
    end
```

## Two root layouts
| | TINGO | Vendor shops |
|---|---|---|
| Folder (the brackets are not in the URL) | `app/(tingo)`: store, account, password pages, admin, `/design` | `app/(vendor)/site/[vendor]` |
| Stylesheet | `tingo.css` | `vendor.css` |
| Look | `data-theme` on `<html>`: Light, Dark, Vineyard, picked by the visitor | `data-vendor-theme` on the site's wrapper: Classic, Gallery, picked by the vendor |
| Own components | `components/*`, `components/admin/*` | `components/vendor-themes/*` |
| Shared | `components/ds`, and cart, checkout and the order page, which take the colours and fonts of the page they are on | the same |

ESLint refuses imports between the two. Going from one to the other is a full page load. An unknown address answers
`app/global-not-found.tsx`, which has neither look (Next's `globalNotFound`, still experimental).

## Talking to the API
- Only `web/lib/api.ts` calls the API; `web/lib/types.ts` is the contract.
- Server components call `API_URL` directly; the browser calls `/api/*`, which Next rewrites to the Go API (same origin).
- `CartProvider` holds the cart returned by the server and replaces it after every call; the guest `Cart-Token` lives in
  localStorage and is dropped after sign-in (the server merges the carts).
- Admin reads use TanStack Query (`adminKeys`); see [lists.md](lists.md).

## Vendor sites
`<vendor slug>.yangla.store` shows that vendor's shop and nothing else ([plan M](../plans/M-vendor-sites.md)). TINGO itself is
`tingo.yangla.store`. A new vendor's site works at once: its slug is its subdomain, and slugs never change.

| Fact | Where |
|---|---|
| Hostname → vendor: the subdomain rule, plus `yangla.store` and `yanglashop.vercel.app` (both Yangla Clothing), which do not follow it | `lib/vendor-sites.ts` |
| `/x` is served from `app/(vendor)/site/[vendor]/x`; the address bar keeps `/x` | `proxy.ts` |
| Pages that do not exist there (`/vendors`, `/account`, `/admin`, password pages) are a 404, and so is `/site/*` on TINGO | `proxy.ts` |
| Another vendor's product, and a subdomain without an active vendor, are "not found" | `site/[vendor]/products/[slug]/page.tsx`, `vendor-themes/header.tsx` |
| Guest checkout only. The cart is separate from TINGO's, because the `Cart-Token` in localStorage is per hostname | `lib/api.ts` |
| A page may call the API on its own hostname, so vendor sites need no `CORS_ORIGIN` entry | `server.sameOrigin` |

Quirks:
- Vendor scoping is what the site shows, not an API rule. The API accepts any active product in a guest cart.
- A vendor named "Tingo" or "WWW" would get a subdomain that belongs to TINGO, so it would have no site of its own.

### Themes
A vendor's owners and staff pick the look of its own site on the Store page ([plan N](../plans/N-vendor-themes.md)). TINGO's pages,
the vendor's page there included, never change.

| Fact | Where |
|---|---|
| Two themes: `classic` (default) and `gallery`. A new one needs a migration (CHECK), the API's allow-list, its values, its components and a picker entry | `vendors.theme`, `profile.go`, `styles/vendor-themes.css`, `components/vendor-themes/*` |
| `data-vendor-theme` on the site's wrapper sets every colour, font and corner that the design system's components use, so cart, checkout and order pages follow without their own code. Give a new theme a value for **every** name: nothing falls back to TINGO's | `app/(vendor)/site/[vendor]/layout.tsx`, `styles/vendor-themes.css` |
| Menus and dialogs open inside the wrapper too, not at the end of the page | `ThemeScope` in `components/ds/portal.tsx` |
| Classic keeps the look TINGO had before the design system (plan U) | `components/vendor-themes/classic/*` |
| Header, home, product page and footer are chosen by theme; the parts both use are in `shared/` | `app/(vendor)/site/[vendor]/*` |
| Gallery's headline is the first sentence of the About text, up to 90 characters; otherwise the vendor's name | `components/vendor-themes/gallery/home.tsx` |
| Gallery opens with the vendor's `photos` (at most six); without any, with its banner and newest products. The photos have no admin screen: only the API and the seed set them | `components/vendor-themes/gallery/home.tsx` |
| The picker is saved with the rest of the page. Its pictures are drawn with the themes' own tokens, so they are no image files | `ThemePicker` in `components/admin/store-page-view.tsx` |

Locally: open `http://<slug>.localhost:3000` and start the API with
`CORS_ORIGIN=http://localhost:3000,http://<slug>.localhost:3000`, because the Next rewrite does not pass the hostname on.

## Currency
Each vendor sells in USD or NPR ([plan O](../plans/O-vendor-currency.md)). The API sends a `currency` next to every amount; the web app never assumes one.

| Fact | Where |
|---|---|
| `money(cents, currency)`: `$74.00`; `Rs 1,200`, and `Rs 1,200.50` only when there are paisa. The currency is required, so the type check finds a screen that forgets it | `lib/format.ts` |
| Amount fields accept `1200`, `1,200.50`, `$48` and `Rs 1,200`. The sign is dropped, it does not choose the currency | `parseMoney` in `lib/form.ts` |
| Sorting by price puts dollars first, in both directions, then sorts by amount | The API (`ListStoreProducts`), for the store and both vendor themes |
| Adding an item in another currency is refused (409 `currency_mismatch`). The page offers "Start a new cart" (same request with `replace_cart`) and "Go to cart" | `lib/use-purchase.ts` (what happens), `product-purchase.tsx` and `vendor-themes/shared/purchase.tsx` (how it looks) |
| A cart that is mixed anyway: flagged items show their own currency and the server's message, and checkout stays closed until they are removed | `components/cart-view.tsx`, `components/checkout-view.tsx` |
| Checkout sends `expected_currency` with `expected_total` | `components/checkout-view.tsx` |
| Owners switch on the Store page. Picking a currency only shows what will happen; the button does it, then the page says how many products were hidden | `components/admin/store-page-view.tsx` |
| A product remembers the currency its price was typed in, and lists show it in that one. After a switch the product form opens with empty prices and a hint ("Was $8.00. Enter the price in Rs."), so it cannot be saved without a new price | `components/admin/product-form-view.tsx` |
| The product form sends the vendor's currency it labelled the price with. On 409 `currency_changed`, Reload brings the new currency; a new product keeps its other fields but its prices are cleared | `components/admin/product-form-view.tsx` |
| Coupon amounts and minimums are in USD, and labelled so | `components/admin/coupons-view.tsx` |

## Key components
| Component | Role |
|---|---|
| `checkout-view.tsx` | Contact, shipping address (`AddressFields`, save to my addresses), billing (same by default), Delivery (cart's options, per-vendor prices, warnings; inside or outside Kathmandu Valley when a vendor charges them differently, never preselected), payment note. A blank address starts in Nepal in a rupee cart, else in the US. Every change is saved to the cart (600 ms debounce) so prices follow the address and reloads keep everything; places the order with `expected_total` and `expected_currency`; maps server field errors (`address.*`, `billing.*`, `delivery_area`) |
| `cart-provider.tsx` | Holds the last cart the server sent. Cart calls run one at a time, in order, so an older answer never replaces a newer cart |
| `cart-view.tsx`, `order-summary.tsx` | Cart lines and totals from the server cart. While an area still has to be picked, the shipping line says "Depends on your area" and the total "Total before delivery" |
| `order-view.tsx` | Order page: heading, payment status and cash still due follow the real status; full address lines, shipping method with the delivery area, billing; one entry per package with status, shipping and tracking (`tracking-info.tsx`, shared with the vendor's order) |
| `admin/order-detail-view.tsx` | Vendor order: items, totals, status buttons, UPS tracking number (until the order is final), customer with how their other orders ended |
| `admin/order-history.tsx` | History card on the vendor order: private notes, status and tracking changes, emails with "Send again". Refreshes every 5 s while an email is on its way |
| `admin/primary-order-view.tsx` | `/admin/platform/orders/[number]`: the whole order with its packages. Also the "Primary order" card on a package's page (super admins only) and the customer card both pages share |
| `admin/store-page-view.tsx` | Store page with the theme picker + Currency (owners only) + Shipping (delivery fee in the vendor's currency; rupee vendors can set a different fee outside Kathmandu Valley; Ships with UPS and ship-from address, USD vendors only) |
| `admin/shipping-settings-view.tsx` | `/admin/platform/shipping`: UPS credentials (checked with UPS before saving, the secret is never filled in) and the standard package (oz, cm) |
| `admin/developers-view.tsx` | `/admin/platform/developers`: other websites that sell through `/v1`: allowed addresses, order page, the two email switches, on/off; copy the key |
| `address-fields.tsx` | Structured address entry: autocomplete combobox + editable fields ([addresses.md](addresses.md)) |
| `account/address-book.tsx` | `/account` Addresses section: add and edit in a SidePanel, delete, make default |
| `admin/common.tsx`, `admin/list/use-list-params.ts`, `lib/form.ts` | What the admin screens share: page body, save handler, one page of a platform list, list state in the URL. Tables and toolbars are in `components/ds` |
| `admin/admin-shell.tsx` | Sidebar (super admins: All orders, Catalog, Coupons, Accounts, Settings; vendors: four links), vendor switcher, user menu, header with breadcrumb, the "acting as" banner. `--shell-top` is the height of what sticks above it |
| `lib/admin-nav.ts` | Which sidebar row a page belongs to. One vendor's order or product, opened from the platform, selects the platform's list; an organization's members select Organizations. A new page under `/admin/platform/v/` needs a look here |
| `admin/{orgs,vendors,coupons,categories,audit}-view.tsx` | The platform lists; adding and editing in a SidePanel |
| `admin/product-form-view.tsx`, `product-sizes.tsx`, `product-images.tsx` | Product editor (sizes, stock deltas, optimistic lock, optional Shipping: weight oz/kg, size mm/cm, free shipping, image upload/delete/reorder, variant image picker) |
| `load-more.tsx`, `lib/use-shop.ts` | Lists that grow while scrolling, in TINGO's shop and the vendor themes ([lists.md](lists.md#shops-more-while-scrolling)) |
| `site-header.tsx` | TINGO's store header; each step towards the order drops more of its links |
| `vendor-shop.tsx`, `product-details.tsx` | Bodies of TINGO's vendor and product pages. Vendor shops have their own |
| `status-badge.tsx`, `item-row.tsx`, `quantity-stepper.tsx`, `product-gallery.tsx` | Small store parts the design system does not have |

Uploaded images have site paths (`/api/store/images/…`), so `next/image` resizes them like the files in `public/`. The admin uploads one photo per request, at most 4 MB (Vercel's request limit). `NEXT_PUBLIC_S3_URL` is only for a public bucket on another host.

Verified against: branch `w-admin-navigation`, 2026-12-29 (admin sidebar); `v-shop-scrolling`, same day (shop lists); `u-design-system`, same day (layouts, themes, components). Earlier: branch `s-shop-api`, 2026-12-29 (Developer settings); branch `r-order-history`, same day (lint, type check, build; plan R's screens in a browser, 1440 and 375 px); theme picker and vendor sites: branch `n-theme-picker`, same day
