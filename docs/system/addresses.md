# Addresses and autocomplete

Package `backend/internal/address`; web `components/address-fields.tsx`, `components/account/address-book.tsx`.
Built in plan I step I1 ([plans/I-shipping.md](../plans/I-shipping.md)).

## The address shape
One structured type everywhere (`address.Address` in Go, `FullAddress` in `web/lib/types.ts`):

| Field | Notes |
|---|---|
| `line1`, `line2` | Street; line 2 optional (apartment, building) |
| `dependent_locality` | Ward, tole, neighbourhood (optional) |
| `city`, `state`, `state_code` | `state_code` filled by the server for US states and Canadian provinces when empty |
| `postal_code` | Required for US, CA, GB, AU, IN, DE, FR; optional elsewhere (e.g. Nepal) |
| `country_code` | ISO 3166-1 alpha-2 (249 codes, same list in `codes.go` and `web/lib/countries.ts`) |
| `lat`, `lng` | Both or neither |
| `place_id`, `provider` | `osm:<type><id>` and `photon` when picked from search; `manual` (no place id) otherwise |
| `formatted` | One-line summary; computed by the server when empty |

`Normalize()` trims and upper-cases; `Validate(prefix)` returns field errors (`billing_` prefix for billing).

## Storage
Table `addresses` (migration 00008): `user_id` (address book) or `vendor_id` (ship-from etc.), at most one set; neither =
platform/other place. One default per user (partial unique index). `vendors.ship_from_address_id` points at one
(used from I3). Orders keep their own JSON snapshot, so editing an address never changes an order.

## Autocomplete

```mermaid
sequenceDiagram
    participant B as Browser (AddressFields)
    participant A as API /store/geo/autocomplete
    participant C as In-memory cache (24 h)
    participant P as Photon (GEOCODER_URL)
    B->>B: type ≥ 3 chars, 300 ms debounce, abort the previous request
    B->>A: GET ?q=…&country=US
    A->>A: rate limit 30 burst, 1 per 2 s per IP (429)
    A->>C: lookup q|country|lang
    alt hit
        C-->>A: suggestions
    else miss
        A->>P: GET /api/?q=…&limit=15 (4 s timeout)
        P-->>A: GeoJSON features
        A->>A: map to Address, drop features without street/city/country, filter country, max 6
        A->>C: store
    end
    A-->>B: {items, enabled}
    B->>B: pick → fills every field (still editable)
```

- Photon (OpenStreetMap, Apache-2.0). Public `photon.komoot.io` by default (fair-use); self-host for real traffic
  (see DEPLOY.md). `GEOCODER_URL=off` → `enabled: false`, the search box is hidden, manual entry only.
- Upstream failure → 503 `geocoder_unavailable`; the UI says so and the fields still work.
- Typing over a picked suggestion's street, area, city, state, postal code or country turns it `manual` and drops
  `lat/lng/place_id` (they no longer describe what was typed).
- The suggestion list shows "© OpenStreetMap contributors" (required by the data licence).

## Address book (signed-in customers)
| Route | Does |
|---|---|
| `GET /store/account/addresses` | `{items}` default first, then oldest first |
| `POST /store/account/addresses` | Create; the first one becomes default; `is_default: true` moves the default; max 20 (409 `address_limit`) |
| `PUT /store/account/addresses/:id` | Replace fields (default flag unchanged) |
| `DELETE /store/account/addresses/:id` | Deleting the default promotes the oldest |
| `POST /store/account/addresses/:id/default` | Make default; answers the list |

Writes lock the user row, so concurrent changes can't create two defaults or pass the cap. Another user's address
answers 404. Shown on `/account` (Addresses section). Checkout adds the shipping address when the customer ticks "Save to
my addresses" (`address.SaveForUser`; skipped when already saved or the book is full).

## Other users of the shape
- Cart `customer.address` / `customer.billing` and order snapshots (`orders.shipping_address`, `billing_address`).
  Orders placed before plan I only have line1, city and postal code.
- Vendor ship-from (`vendors.ship_from_address_id`, row with `vendor_id`), the UPS origin.

Verified against: `i-shipping` @ I6
