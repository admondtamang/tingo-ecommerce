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
        store_page["/admin/store-page"]
        members["/admin/members"]
        platform["/admin/platform: orders, products, orgs, vendors,<br/>coupons, categories, users, audit,<br/>v/[vendor]/orders|products|members"]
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
| `checkout-view.tsx` | Contact (email/phone, one required), shipping address, billing ("same as shipping" default), place order, maps server field errors |
| `cart-view.tsx`, `order-summary.tsx` | Cart lines and totals from the server cart |
| `order-view.tsx` | Order page: vendor packages, shipping and billing |
| `address-fields.tsx` | Structured address entry: autocomplete combobox + editable fields ([addresses.md](addresses.md)) |
| `account/address-book.tsx` | `/account` Addresses section: add, edit, delete, make default |
| `admin/list/*` | `DataTable`, `Pagination`, `SearchInput`, `FilterSelect`, `useListParams` |
| `admin/product-form-view.tsx` | Product editor (sizes, stock deltas, optimistic lock) |

Verified against: `i-shipping` @ I1
