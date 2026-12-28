# Web app (`web/`)

Next.js 16 (App Router, Cache Components), React 19, Tailwind v4.

```mermaid
flowchart TD
    subgraph store[Storefront - AccountProvider + CartProvider]
        home["/ (storefront)"] --> pdp["/products/[slug]"]
        vendors["/vendors, /vendors/[slug]"] --> pdp
        pdp --> cart["/cart"] --> checkout["/checkout"] --> order["/orders/[number]"]
        account["/account, /account/login, /account/register"]
        reset["/forgot-password, /reset-password"]
    end
    subgraph admin[Admin - AdminQueryProvider]
        alogin["/admin/login"]
        vorders["/admin/orders, /orders/[id]"]
        vproducts["/admin/products, /new, /[id]"]
        store_page["/admin/store-page (+ shipping)"]
        members["/admin/members"]
        platform["/admin/platform: orders, products, orgs, vendors,<br/>coupons, categories, users, audit, shipping,<br/>v/[vendor]/orders|products|members"]
    end
```

## Talking to the API
- Only `web/lib/api.ts` calls the API; `web/lib/types.ts` is the contract.
- Server components call `API_URL` directly; the browser calls `/api/*`, which Next rewrites to the Go API (same origin).
- `CartProvider` holds the cart returned by the server and replaces it after every call; the guest `Cart-Token` lives in
  localStorage and is dropped after sign-in (the server merges the carts).
- Admin reads use TanStack Query (`adminKeys`); see [lists.md](lists.md).

## Key components
| Component | Role |
|---|---|
| `checkout-view.tsx` | Contact, shipping address (`AddressFields`, save to my addresses), billing (same by default), Delivery (cart's options, per-vendor prices, warnings), payment note. Every change is saved to the cart (600 ms debounce) so prices follow the address and reloads keep everything; places the order with `expected_total`; maps server field errors (`address.*`, `billing.*`) |
| `cart-view.tsx`, `order-summary.tsx` | Cart lines and totals from the server cart |
| `order-view.tsx` | Order page: full address lines, shipping method, vendor packages with their shipping, billing |
| `admin/store-page-view.tsx` | Store page + Shipping (COD fee, Ships with UPS, ship-from address) |
| `admin/shipping-settings-view.tsx` | `/admin/platform/shipping`: standard package (oz, cm) |
| `address-fields.tsx` | Structured address entry: autocomplete combobox + editable fields ([addresses.md](addresses.md)) |
| `account/address-book.tsx` | `/account` Addresses section: add, edit, delete, make default |
| `admin/list/*` | `DataTable`, `Pagination`, `SearchInput`, `FilterSelect`, `useListParams` |
| `admin/product-form-view.tsx` | Product editor (sizes, stock deltas, optimistic lock, optional Shipping: weight oz/kg, size mm/cm, free shipping, image upload/delete/reorder, variant image picker) |
| `product-gallery.tsx` | Storefront product image gallery with thumbnails |

Uploaded images have site paths (`/api/store/images/…`), so `next/image` resizes them like the files in `public/`. The admin uploads one photo per request, at most 4 MB (Vercel's request limit). `NEXT_PUBLIC_S3_URL` is only for a public bucket on another host.

Verified against: `k-product-images` @ K5
