# I — Addresses, UPS rates, cash-on-delivery fee, free shipping

Status: **done** (I1–I7). Built as planned, with these differences: `PATCH /store/cart/customer` checks only what is
wrong (not what is missing) so drafts save while typing; checkout field keys are `address.*` / `billing.*`;
`vendor_orders.shipping_detail` holds method and service (no package yet); the fallback method is not stored, so a
choice returns when its option does; vendor settings route is `PUT /admin/vendors/:v/shipping` (not `/profile`).
Touches: [data-model](../system/data-model.md), [api](../system/api.md), [cart-checkout](../system/cart-checkout.md),
[orders-emails](../system/orders-emails.md), [web](../system/web.md).

## Goal
The customer picks **UPS** or **Cash on delivery** in the cart/checkout and sees the real shipping cost before ordering.
UPS prices come live from UPS using each product's weight and size. Vendors set a fixed cash-on-delivery fee. Addresses
become structured, with autocomplete. **The cart is where all of this lives**: `GET /store/cart` returns the address,
the chosen method, every option with its price, and the totals; checkout just turns that cart into an order.

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | UPS rates | Live UPS Rating API. Credentials in the server `.env`. Without them, UPS is hidden. |
| 3 | Addresses | Structured (country, state, dependent locality, lat/lng, place id…) in an `addresses` table for customers, vendors and other places. Open-source autocomplete. One shared address component. |
| 4 | Dimensions | Product level. |
| 5 | Units | Stored as grams / millimetres; display unit remembered. Weight **oz (default)** or kg; size **mm (default)** or cm. Optional section. |
| 6 | Missing dimensions | UPS still offered; those products use the **standard package** and the cart carries a warning: "Some products have no size or weight, so standard rates were used." |
| 7 | Free shipping | Per product. Adds nothing to the UPS package; does **not** waive the vendor's COD fee. |
| 8 | Vendor methods | Vendor setting "Ships with UPS" (default off). Any COD-only vendor in the cart → no UPS option. |
| 9 | Multi-vendor | One method per order. COD = sum of vendor fees. UPS = one rate per vendor (own ship-from), summed. Each vendor's share stored on its vendor order. |
| 10 | COD fee | Fixed per vendor per order, default $0, ≥ 0. |
| 11 | Coupons | Products only, never shipping. |
| 12 | Email | Confirmation shows method, shipping per vendor and billing address. |
| — | Cart is the source | Address, billing, contact, method and rates are on the cart and in the cart response. Checkout reads them from the cart. |

## Design

### Where the data lives

```mermaid
erDiagram
    users ||--o{ addresses : "address book"
    vendors ||--o{ addresses : "ship-from etc."
    vendors |o--o| addresses : "ship_from_address_id"
    carts ||--o{ cart_items : holds
    carts {
        jsonb customer "contact, shipping + billing address (structured)"
        text shipping_method "cod | ups | null"
        jsonb shipping_rates "cached UPS rates + fingerprint + expires_at"
    }
    products {
        int weight_g "nullable"
        int length_mm "nullable"
        int width_mm "nullable"
        int height_mm "nullable"
        text weight_unit "oz | kg"
        text dim_unit "mm | cm"
        bool free_shipping
    }
    vendors {
        bigint cod_fee_cents
        bool ups_enabled
    }
    orders {
        text shipping_method "cod | ups"
        jsonb shipping_address "snapshot, structured"
    }
    vendor_orders {
        bigint shipping_cents
        jsonb shipping_detail "service, package, warnings"
    }
```

### Cart response (new `shipping` block)

```jsonc
{
  "version": 12,
  "items": [...], "vendors": [...], "coupon": null, "errors": [],
  "customer": {
    "email": "a@b.co", "phone": "", "name": "Asha",
    "address": { "line1": "…", "line2": "", "dependent_locality": "", "city": "…", "state": "…", "state_code": "CA",
                 "postal_code": "94103", "country_code": "US", "lat": 37.77, "lng": -122.41,
                 "place_id": "osm:W123", "provider": "photon", "formatted": "…" },
    "billing": null,               // null = same as shipping
    "save_address": true,
    "note": ""
  },
  "shipping": {
    "method": "ups",               // chosen, or the default (see below)
    "options": [
      { "method": "cod", "available": true,  "total": 800,
        "vendors": [{ "vendor_id": "…", "cents": 300 }, { "vendor_id": "…", "cents": 500 }] },
      { "method": "ups", "available": true,  "total": 2140, "service": "UPS Ground",
        "vendors": [{ "vendor_id": "…", "cents": 1290 }, { "vendor_id": "…", "cents": 850 }],
        "warnings": [{ "code": "standard_package", "product_id": "…", "title": "Wool Beanie" }] }
    ]
  },
  "totals": { "subtotal": 12000, "discount": 0, "shipping": 2140, "total": 14140, "currency": "USD" }
}
```

- `vendors[]` (existing) also gets `shipping` (that vendor's share for the chosen method).
- Unavailable options keep `available: false` + `reason`: `not_configured` (no UPS credentials — option omitted entirely),
  `vendor_cod_only`, `no_ship_from` (a vendor has no ship-from address), `address_needed`, `ups_error`, `cod_unavailable`
  (existing COD flags, see open question).
- Default method: `cod` until the customer picks; if the chosen one becomes unavailable, the cart falls back to `cod` and
  adds an info problem `shipping_method_changed`.

### Endpoints
| Route | Change |
|---|---|
| `PATCH /store/cart/customer` | Accepts the structured `address`, `billing` (or null), `save_address`. Changing the address invalidates the UPS rates. |
| `PUT /store/cart/shipping` `{method}` | **New.** Choose `cod` or `ups`; 409 with the cart if not available. |
| `GET /store/cart` and every cart route | Return the `shipping` block and totals including shipping. |
| `POST /store/checkout` `{expected_total}` | Contact, addresses and method now come **from the cart**. `expected_total` = the total the customer saw; if the server's total differs → 409 `total_changed` with the fresh cart. |
| `GET /store/geo/autocomplete?q=&country=&lang=` | **New.** Address suggestions (normalized), via the geocoder proxy. |
| `GET/POST/PATCH/DELETE /store/account/addresses[/:id]` | **New.** Customer address book (signed in). |
| `PUT /admin/vendors/:v/profile` | Adds `cod_fee_cents`, `ups_enabled`, `ship_from` address. |
| `PUT /admin/vendors/:v/products/:id` | Adds weight, dimensions, units, `free_shipping`. |
| `GET/PUT /admin/platform/settings/shipping` | **New.** Standard package (super admin). |

### How the cart gets UPS rates

`Calculate()` stays pure and stays the only place totals are computed. The handler fetches rates (I/O) **before**
calling it and passes them in.

```mermaid
sequenceDiagram
    participant W as Web
    participant H as cart handler
    participant R as shipping.Rater
    participant U as UPS Rating API
    participant C as cart.Calculate
    W->>H: any cart call
    H->>H: load cart, lines (+ weight/dims/free), vendors (fee, ups_enabled, ship-from)
    H->>R: Rates(cart lines, address)
    R->>R: fingerprint = sha256(items+qty+dims, address, ship-froms, standard package)
    alt cached on carts.shipping_rates, same fingerprint, not expired (15 min)
        R-->>H: cached rates
    else
        par one request per UPS vendor
            R->>U: Rate (package per vendor)
        end
        U-->>R: prices (or error / timeout 5 s)
        R->>H: rates, handler stores them on the cart
    end
    H->>C: Input{lines, coupon, customer, method, rates, vendor fees}
    C-->>H: Cart with shipping block + totals
    H-->>W: full cart
```

- UPS is only called when the address is complete, UPS is configured, and every vendor ships with UPS and has a ship-from.
- A vendor whose items are all free shipping → $0, no call.
- One package per vendor: weight = Σ item weight × qty (free-shipping items skipped; missing weight → standard package
  weight); box = longest length × longest width × stacked heights. `shortcut:` estimate until vendors define boxes.
- Units sent: LBS/IN for US origins, KGS/CM elsewhere. Service 03 (UPS Ground) only for now.

### Which options are offered

```mermaid
flowchart TD
    S[Cart] --> A{Address complete?}
    A -- no --> X1[COD: fee shown<br/>UPS: address_needed]
    A -- yes --> C{UPS credentials set?}
    C -- no --> X2[COD only, UPS omitted]
    C -- yes --> V{Every vendor:<br/>ups_enabled and ship-from?}
    V -- no --> X3[COD, UPS unavailable:<br/>vendor_cod_only / no_ship_from]
    V -- yes --> Q[Get rates]
    Q -- error --> X4[COD, UPS unavailable: ups_error]
    Q -- ok --> X5[COD and UPS<br/>+ standard_package warnings]
```

### Checkout

```mermaid
sequenceDiagram
    participant W as Web
    participant S as checkout.Place
    participant DB as Postgres
    W->>S: POST /store/checkout {expected_total}
    S->>S: refresh UPS rates if stale (outside the transaction)
    S->>DB: BEGIN, lock cart, Load + Calculate (with those rates)
    S->>S: validate contact + address from cart (422 fields as today)
    alt chosen method unavailable / total != expected_total
        S-->>W: 409 shipping_unavailable / total_changed + fresh cart
    end
    S->>DB: stock + coupon UPDATEs (unchanged)
    S->>DB: INSERT orders (shipping_method, address snapshots, shipping_cents)
    S->>DB: INSERT vendor_orders (shipping_cents, shipping_detail)
    S->>DB: save address to address book if signed in and save_address
    S->>DB: outbox, DELETE cart, COMMIT
```

`orders.shipping_cents` = Σ vendor `shipping_cents`. `vendor_orders.total_cents` = subtotal − discount + shipping;
commission stays on products only (subtotal − discount).

### Addresses and autocomplete
- `addresses` table (columns as in the ER diagram plus label, name, phone, line1/2, dependent_locality, city, state,
  state_code, postal_code, country_code char(2), lat/lng, place_id, provider, formatted, is_default). Two nullable FKs
  (`user_id`, `vendor_id`, at most one set; neither = platform/other place) so the database enforces ownership.
- Orders keep JSON snapshots; editing an address never changes a placed order.
- Geocoder: [Photon](https://github.com/komoot/photon) (OpenStreetMap, Apache-2.0), proxied by the API: provider
  swappable, rate limit 30/min per IP, 24 h cache. `GEOCODER_URL` (default public instance; self-host for production).
  Manual entry always works.
- `<AddressFields>`: ARIA combobox, 300 ms debounce, ≥ 3 chars; picking fills every field; all stay editable. Used in
  checkout (shipping, billing), account address book, vendor store page.

### Web
- Cart page: shipping estimate once an address is known.
- Checkout: Contact → Shipping address (`<AddressFields>`, "Save to my addresses") → Billing → **Delivery** (radio per
  option with total, per-vendor breakdown when several vendors, warnings) → Place order (sends `expected_total`).
  Every field change saves to the cart (debounced), so reloads keep everything.
- Product form: optional **Shipping** section (weight + unit, L×W×H + unit, Free shipping).
- Store page: COD fee, Ships with UPS, ship-from address.
- Order page, admin order detail, emails: method, shipping per vendor, billing.

## Resolved questions
1. **Payment for UPS orders** → no online payment for now. Every order is paid in cash (`orders.payment_method`
   stays `'cod'`, UPS collects on delivery); the new `shipping_method` is how it travels.
2. **Existing COD switches** (`vendors.cod_enabled`, `products.cod_eligible`) → they now only remove the COD *option*;
   the cart blocks only when no option is left.

## Not in scope
Other UPS services, real box definitions, label printing/tracking, online payment, international duties.

## Tests
- Unit: unit conversion, package building, option availability, totals with 1 and 2 vendors, free-shipping items,
  standard-package warnings, fallback when a method disappears.
- UPS client against an `httptest` fake (token refresh, rate parse, errors, timeout). Live UPS only with credentials.
- Geocoder proxy against a fake Photon.
- Cart + checkout with real Postgres: rates cached by fingerprint, address change refetches, `total_changed`,
  COD-only vendor hides UPS, coupon never touches shipping, concurrency tests unchanged.
- Playwright desktop + phone: address autocomplete (stubbed), delivery choice, product Shipping section, store page.

## Steps
I1 addresses + geocoder + `<AddressFields>` → I2 product shipping fields → I3 vendor settings + standard package →
I4 UPS client → I5 cart shipping block + checkout from cart → I6 order page, admin, emails → I7 docs + Playwright.

## Docs to update when done
- [x] system/data-model.md (new tables/columns, ER diagram)
- [x] system/api.md (new routes)
- [x] system/cart-checkout.md (shipping block, rate flow, checkout from cart, new error codes)
- [x] system/orders-emails.md (email contents)
- [x] system/web.md (checkout, product form, store page, address component)
- [x] PLAN.md row → Done

## Next phase: H — cache for the public API
Cache `/store/*` reads (products, product, categories, vendors, vendor page). Writes that change them (product, variant,
stock, category, vendor, store page, checkout stock changes) bump a version that is part of the cache key, so changes
show immediately. In-process LRU for one API instance; Redis for several. `ETag`/`Cache-Control` on responses. Gets its
own plan before work starts.
