# I — Addresses, UPS rates, cash-on-delivery fee, free shipping

Status: **draft, awaiting approval.** Phase H (cache for the public API) comes after this; see the end.

## Decisions (from the Q&A)

| # | Topic | Decision |
|---|---|---|
| 1 | UPS rates | **Live UPS Rating API.** Credentials go in the server `.env`. Without them, UPS is hidden from customers. |
| 3 | Addresses | Full structured address (country, state, dependent locality, lat/lng, place id…) in its own `addresses` table for customers, vendors and other places. Autocomplete from an open-source geocoder. One shared address component. |
| 4 | Dimensions | Product level (not per size). |
| 5 | Units | Stored as grams and millimetres; the unit the vendor picked is remembered for display. Weight: **oz (default)** or kg. Size: **mm (default)** or cm. |
| 6 | Missing dimensions | UPS still shown. Those products use the **standard package** (platform setting) and checkout shows: "Some products have no size or weight, so standard rates were used." |
| 7 | Free shipping | A free-shipping product adds nothing to the UPS package. It does **not** waive the vendor's cash-on-delivery fee. |
| 8 | Vendor methods | Each vendor has "Ships with UPS" on/off (default off = cash on delivery only). If **any** vendor in the cart is COD-only, UPS is not offered. |
| 9 | Multi-vendor | One method per order. COD: sum of each vendor's fee. UPS: one rate request per vendor (each ships from its own address), summed. Each vendor's share is stored on its vendor order. |
| 10 | COD fee | Vendor sets a fixed fee per order; default $0, never negative. COD can't be turned off. |
| 11 | Coupons | Discount products only, never shipping. |
| 12 | Email | Confirmation email shows method, shipping cost per vendor and billing address. |

**Assumption:** payment stays cash for every order (no online payment). "UPS" means UPS delivers; "Cash on delivery" means the vendor delivers and collects. Tell me if UPS orders must be paid differently.

## I1 — Addresses

Migration 00008:

```sql
CREATE TABLE addresses (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id            uuid REFERENCES users (id) ON DELETE CASCADE,
    vendor_id          uuid REFERENCES vendors (id) ON DELETE CASCADE,
    label              text NOT NULL DEFAULT '',          -- "Home", "Warehouse"
    name               text NOT NULL DEFAULT '',
    phone              text NOT NULL DEFAULT '',
    line1              text NOT NULL,
    line2              text NOT NULL DEFAULT '',
    dependent_locality text NOT NULL DEFAULT '',          -- ward, tole, neighbourhood
    city               text NOT NULL,
    state              text NOT NULL DEFAULT '',
    state_code         text NOT NULL DEFAULT '',          -- "CA", "P3"
    postal_code        text NOT NULL DEFAULT '',
    country_code       char(2) NOT NULL,                  -- ISO 3166-1 alpha-2
    lat                double precision,
    lng                double precision,
    place_id           text NOT NULL DEFAULT '',          -- provider id, e.g. "osm:W123"
    provider           text NOT NULL DEFAULT '',          -- "photon" | "manual"
    formatted          text NOT NULL DEFAULT '',
    is_default         boolean NOT NULL DEFAULT false,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    CHECK (num_nonnulls(user_id, vendor_id) <= 1),        -- neither = platform/other place
    CHECK ((lat IS NULL) = (lng IS NULL))
);
CREATE INDEX addresses_user_idx   ON addresses (user_id)   WHERE user_id IS NOT NULL;
CREATE INDEX addresses_vendor_idx ON addresses (vendor_id) WHERE vendor_id IS NOT NULL;
CREATE UNIQUE INDEX addresses_one_default_user ON addresses (user_id) WHERE is_default;
ALTER TABLE vendors ADD COLUMN ship_from_address_id uuid REFERENCES addresses (id) ON DELETE SET NULL;
```

- Two nullable FKs instead of `owner_type/owner_id`, so the database enforces ownership and cascades.
- **Orders keep a JSON snapshot** of the address (extended with the new fields). An order must not change when someone edits their address book. Old orders keep the fields they had.
- Logged-in customers get an address book (account page) and a "Save to my addresses" box at checkout (default on). Guests are not stored in `addresses`.
- Vendors set a ship-from address on the store page. UPS is unavailable for a vendor without one.

**Autocomplete:** [Photon](https://github.com/komoot/photon) (OpenStreetMap data, Apache-2.0). Its search result already has every field, so one call fills the form.
- The API proxies it: `GET /store/geo/autocomplete?q=&country=&lang=` → list of normalized addresses. The proxy hides the provider, lets us swap it, rate-limits per IP (30/min), and caches answers for 24 h.
- `GEOCODER_URL` defaults to `https://photon.komoot.io` (fair-use public instance). For production, self-host Photon (one Docker container) and point the URL at it.
- Nominatim's public server forbids autocomplete, so it is not used.
- If the geocoder fails or finds nothing, the user types the address by hand. Every field stays editable after autofill.

**`<AddressFields>` component** (web): ARIA combobox, 300 ms debounce, min 3 characters, keyboard support. Picking a result fills line1, dependent locality, city, state, postal code, country, lat/lng and place id. Used in checkout (shipping and billing), the account address book and the vendor store page.

**Validation (API):** country must be a valid ISO code; line1, city required; postal code required for UPS destinations; lat in −90..90, lng in −180..180; length limits on every field.

## I2 — Product shipping fields

Migration 00009 on `products`:

| Column | Type | Note |
|---|---|---|
| `weight_g` | integer NULL, > 0 | |
| `length_mm`, `width_mm`, `height_mm` | integer NULL, > 0 | all three or none (CHECK) |
| `weight_unit` | text `'oz'`/`'kg'`, default `'oz'` | display only |
| `dim_unit` | text `'mm'`/`'cm'`, default `'mm'` | display only |
| `free_shipping` | boolean default false | |

Edit-product form gets an optional **Shipping** section: weight + unit, L×W×H + unit, and "Free shipping". Conversion lives in one tested helper (Go and TS): 1 oz = 28.349523125 g.

## I3 — Vendor settings

`vendors`: `cod_fee_cents bigint NOT NULL DEFAULT 0 CHECK (>= 0)`, `ups_enabled boolean NOT NULL DEFAULT false`, plus `ship_from_address_id` from I1. Edited on the store page.

Platform setting (super admin): **standard package** used for products without size/weight. Default 16 oz, 300×250×100 mm.

## I4 — UPS client (`internal/shipping/ups`)

- OAuth client credentials (`UPS_CLIENT_ID`, `UPS_CLIENT_SECRET`, `UPS_ACCOUNT_NUMBER`, `UPS_ENV=test|production`). Token cached until shortly before expiry. If any is missing, UPS is off.
- Rating API, `RequestOption=Rate`, service **03 UPS Ground** only for now (more services later if wanted).
- Units sent as LBS/IN for US origins and KGS/CM elsewhere, converted from grams/mm.
- **One package per vendor:** weight = sum of item weight × quantity (free-shipping items skipped); box = longest length, longest width, heights stacked. `shortcut:` comment noting this is an estimate until we have real box sizes.
- A vendor whose items are all free shipping costs $0 with no UPS call.
- 5 s timeout; a failure or non-USD currency makes UPS "unavailable right now" while COD still works. The UPS response is logged on failure, never the credentials.

## I5 — Quote and checkout

- `POST /store/cart/shipping-quote {address}` → both methods:
  `{ cod: {total, vendors:[{vendor_id, cents}]}, ups: {available, reason?, total, vendors:[…], warnings:[{product_id,title}]}, quote_id }`.
- The quote is saved in `shipping_quotes` (cart id, cart version, address hash, lines, expires in 15 min), so it works across API instances and the price the customer saw is the price charged.
- Checkout request adds `shipping_method: "cod" | "ups"` and `quote_id`. The server recomputes if the quote expired or the cart/address changed; if the price changed it returns **409** with the new quote and the UI asks the customer to confirm.
- Storage (migration 00010): `orders.shipping_method` (`'cod'|'ups'`, existing rows `'cod'`), `vendor_orders.shipping_cents` (default 0) and `vendor_orders.shipping_detail jsonb` (service, package, UPS rate). `orders.shipping_cents` = sum of vendor shares. Commission stays on products only.

**Checkout UI:** after the shipping address is filled, a "Delivery" section shows radio options:
- **Cash on delivery** — total, with a per-vendor breakdown when there are several vendors.
- **UPS Ground** — total + per-vendor breakdown + the standard-rates warning if any product lacked size/weight. Hidden when UPS is off, a vendor is COD-only, or a vendor has no ship-from address; shown disabled with a reason when UPS fails.

## I6 — Display and email

Order page, admin order detail and confirmation email show method, shipping per vendor and billing address.

## I7 — Tests

- Unit: unit conversion, package building, totals with 1 and 2 vendors, free-shipping items, missing dimensions → warning.
- UPS client against an `httptest` fake (token refresh, rate parse, errors, timeout). Live UPS is tested only once you provide credentials.
- Geocoder proxy against a fake Photon (this sandbox can't reach photon.komoot.io).
- Checkout: quote → order, expired quote, price changed → 409, COD-only vendor hides UPS, coupon doesn't touch shipping.
- Playwright desktop + phone: address autocomplete (stubbed), product shipping section, checkout method switch.

## Order of work

I1 → I2 → I3 → I4 → I5 → I6, one PR when done (or one per step if you prefer smaller PRs).

## Phase H (after I) — cache for the public API

Cache `/store/*` reads (products, product, categories, vendors, vendor page). Every write that changes those (product, variant, stock, category, vendor, store page, order placing that changes stock) bumps a version, and the cache key includes it, so changes show immediately. In-process LRU for one API instance; Redis if you run more than one. `Cache-Control`/`ETag` on responses. Plan H gets its own doc before work starts.
