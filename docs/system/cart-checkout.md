# Cart and checkout

## Cart

The cart lives on the server (`carts`, `cart_items`). A guest is identified by an opaque `Cart-Token` (only its
SHA-256 is stored; the web keeps the raw token in localStorage). A signed-in shopper has one account cart; at sign-in
the guest cart merges into it (quantities summed, capped at 99; coupon and contact kept).

A cart also belongs to where it was made: `carts.api_client_id` is empty for TINGO and names the website for `/v1`. Every lookup by token
compares it, so a token works only there, and a cart from another website is never merged at sign-in.

**One currency per cart (plan O).** The cart has no currency column: it is the one its first line's price was typed in, and an empty
cart is USD. Adding an item in another currency answers 409 `currency_mismatch` with the cart; the same request with `replace_cart: true`
deletes every line and adds the item in one transaction (coupon and contact stay). Nothing is converted.

```mermaid
sequenceDiagram
    participant W as Web (cart-provider)
    participant H as cart handler
    participant DB as Postgres
    participant C as cart.Calculate
    W->>H: POST /store/cart/items {variant_id, quantity}
    H->>DB: BEGIN, find/create cart, lock, upsert item, version++
    H->>DB: load lines (variant, product, vendor, stock), coupon
    H->>C: Input{lines, coupon, customer, now}
    C-->>H: Cart{items, vendors, totals, errors}
    H->>DB: COMMIT
    H-->>W: full Cart (+ Cart-Token for a new guest cart)
```

### `Calculate()` (`backend/internal/cart/calc.go`)
A pure function, the **only** place totals are computed. For each line:
- unavailable (product not active, vendor inactive, stock 0, or a price typed in another currency than the vendor's) →
  `unavailable`
- in another currency than the cart (after a sign-in merge or a vendor's switch) → `currency_mismatch`, blocking
- quantity > stock → `insufficient_stock`

A line's `currency` is the one its price was typed in. When that or the vendor's currency is not the cart's, the line stays in
`items` and `item_count` but is left out of the subtotal, vendor groups, coupon and shipping (`counts`).

Then: subtotal; coupon (`coupon_invalid|expired|exhausted|min_subtotal` are reported but not blocking — the coupon just
doesn't apply; coupons never touch shipping; amounts in coupons are USD, so a fixed value or a minimum is `coupon_invalid` on
an NPR cart, and a percentage without a minimum works in both); vendor groups; discount split per vendor (largest remainder); **shipping**
(below); `total = subtotal - discount + shipping`.

Response shape (`Cart` in `web/lib/types.ts`):
`{version, items[], item_count, coupon, totals{subtotal,discount,shipping,total,currency}, customer, shipping, vendors[], errors[]}`.
`vendors[].shipping` is that vendor's share for the chosen method.

`customer` is saved by `PATCH /store/cart/customer` while the customer types (omitted fields are kept):
`{email, phone, name, address (structured, see addresses.md), billing (null = same as shipping), save_address, note}`.
Only what is wrong is refused here (lengths, unknown country), not what is missing; checkout checks completeness.

## Shipping (plan I)

The cart carries the delivery choice. Inputs: product weight/size/free shipping, vendor `cod_fee_cents`,
`outside_valley_fee_cents`, `shipping_carrier`, ship-from address, the standard package (`shipping_settings`),
`carts.shipping_method`, `carts.delivery_area`, and a UPS quote.

### Inside and outside Kathmandu Valley ([plan P](../plans/P-delivery-areas.md))
When a vendor in the cart has an outside fee, `options` lists `cod` twice, once per `area`, each with its own total:

```json
"shipping": {
  "method": "cod", "area": null,
  "options": [
    { "method": "cod", "area": "inside_valley",  "available": true, "total": 10000, "vendors": [{ "vendor_id": "…", "cents": 10000 }] },
    { "method": "cod", "area": "outside_valley", "available": true, "total": 20000, "vendors": [{ "vendor_id": "…", "cents": 20000 }] }
  ]
}
```
- The shopper picks one area for the whole order. A vendor with a single fee charges it in both.
- **Nothing is picked for them.** Until they pick, `area` is null, no delivery fee is in any total, and checkout answers 422 on
  `delivery_area`. This also holds when another method falls back to COD: an area is never guessed.
- Only rupee vendors can have an outside fee and only dollar vendors can use UPS, so with one currency per cart the two never meet.
- An area left on the cart after the vendor went back to one fee is ignored: `area` is null and so is `orders.delivery_area`.
- The area is not checked against the address. The vendor sees both on the order.

### Options

```json
"shipping": {
  "method": "ups",
  "options": [
    { "method": "cod", "available": true, "total": 250, "vendors": [{ "vendor_id": "…", "cents": 250 }] },
    { "method": "ups", "available": true, "total": 1290, "service": "UPS Ground",
      "vendors": [{ "vendor_id": "…", "cents": 1290 }],
      "warnings": [{ "code": "standard_package", "product_id": "…", "title": "White Tee" }] }
  ]
}
```

```mermaid
flowchart TD
    S[Cart] --> COD{Every product cod_eligible<br/>and vendor cod_enabled?}
    COD -- yes --> C1[COD: sum of vendor fees, one per vendor<br/>twice, inside and outside, when a vendor has areas]
    COD -- no --> C2[COD unavailable: cod_unavailable]
    S --> K{UPS credentials saved?}
    K -- no --> U0[UPS option omitted]
    K -- yes --> V{Every vendor's<br/>shipping_carrier is ups?}
    V -- no --> U1[UPS: vendor_cod_only]
    V -- yes --> F{Every vendor has a ship-from?}
    F -- no --> U2[UPS: no_ship_from]
    F -- yes --> A{Address complete?}
    A -- no --> U3[UPS: address_needed]
    A -- yes --> Q[One box per vendor, one UPS quote each]
    Q -- error --> U4[UPS: ups_error]
    Q -- ok --> U5[UPS: sum of quotes + standard_package warnings]
```

- **Box per vendor** (`shipping.BuildPackage`): weights add up (× qty), length/width are the largest, heights stack.
  Free-shipping items are left out (a vendor with only free items costs $0, no UPS call). A missing weight or size uses
  the standard package and adds a `standard_package` warning. Free shipping never waives the COD fee.
- **Method**: the chosen one (`PUT /store/cart/shipping`) if available, else the first available (COD, then UPS) with an
  info problem `shipping_method_changed` when the customer had chosen. The fallback is not stored, so the choice comes
  back when the option does.
- **Blocking**: only when no option is available. Then each non-COD item gets `cod_unavailable`. Not while UPS only
  waits for the address (`address_needed`).

### UPS quotes (`backend/internal/cart/rates.go`)
`cart.Load(ctx, q, cart, now, Rates{Carriers, Live})` fetches the quote **before** `Calculate`, which stays pure.
`Carriers` reads the credentials a super admin saved (`shipping_carriers`) on every load, so turning UPS on, off or to
other credentials works at once on every API instance; the client and its sign-in token are kept while they don't change.

```mermaid
sequenceDiagram
    participant H as cart handler / checkout
    participant L as cart.Load
    participant DB as Postgres
    participant U as UPS Rating API
    H->>L: Load(cart, Rates{Carriers, Live})
    L->>DB: lines, coupon, shipping_settings, shipping_carriers, ship-from addresses
    L->>L: fingerprint = sha256(destination, origins, boxes)
    alt carts.shipping_rates has this fingerprint and is not expired
        L->>L: use the cached quote
    else Live
        L->>U: one Rate call per vendor box, in parallel (5 s)
        U-->>L: cents (or an error)
        L->>DB: UPDATE carts SET shipping_rates (15 min, errors 1 min)
    else not Live (inside a transaction)
        L->>L: UPS unavailable for now, NeedsRates = true
    end
    L->>L: Calculate(Input{…, Method, Std, UPS quote})
```

UPS is never called while a cart row is locked: mutations read the cache inside their transaction and, when
`NeedsRates()`, load again after commit. Checkout warms the quote before its transaction.

## Checkout (`POST /store/checkout`)

Body: `{expected_total, expected_currency?}`. Contact, addresses, note and delivery method come **from the cart**.

```mermaid
sequenceDiagram
    participant W as Web
    participant S as checkout.Service.Place
    participant DB as Postgres
    W->>S: POST /store/checkout {expected_total, expected_currency}
    S->>S: cart.Load live (refresh the UPS quote, no locks held)
    S->>DB: BEGIN, SELECT cart FOR UPDATE
    S->>S: cart.Load (cache only) + Calculate
    S->>S: validate cart customer (422 with field errors)
    alt blocking errors
        S-->>W: 409 cart_invalid + fresh cart
    else coupon attached but no longer valid
        S-->>W: 409 coupon_* + fresh cart
    else total or currency differs from what was expected
        S-->>W: 409 total_changed + fresh cart
    end
    loop items sorted by variant id (no deadlocks)
        S->>DB: UPDATE variants SET stock = stock - qty WHERE stock >= qty
    end
    S->>DB: UPDATE coupons SET used_count+1 WHERE used_count < max_uses
    S->>DB: INSERT orders (currency, shipping_method, delivery_area), vendor_orders (shipping_cents, shipping_detail), order_items
    S->>DB: INSERT outbox (customer confirmation, vendor new-order)
    S->>DB: save the address to the book (signed in and save_address)
    S->>DB: DELETE cart, COMMIT
    S-->>W: 201 Order (+ access_key for guests)
```

- If the chosen method fell back (UPS down), the shopper sees COD and its total; checkout places a COD order. The
  web sends the total shown on screen as `expected_total`, so any change they did not see answers `total_changed`.
- Field keys of the 422: `contact`, `email`, `phone`, `name`, `address.<field>`, `billing.name`, `billing.<field>`, `delivery_area`, `note`.
- A failed stock or coupon UPDATE rolls back and answers 409 with the fresh cart, so the UI shows what changed.
- Concurrency is tested: 20 concurrent checkouts for the last unit → exactly one order.
- `ListCartLines` reads price, status and currency in one statement, so a checkout racing a vendor's currency switch places the
  order as it was shown or answers `cart_invalid` (tested).
- Vendor order totals: `total = subtotal - discount share + shipping`; `commission = (subtotal - discount share) ×
  commission_bps / 10000` (never on shipping). `orders.shipping_cents` = Σ vendor shipping.
- Every order is paid in cash (`payment_method = 'cod'`); `shipping_method` is how it travels.
- Saving the address skips an address already in the book and a full book (20).

## Shop API (`/v1`)
Other websites use the same cart and checkout ([plan S](../plans/S-shop-api.md)). What differs, all in `checkout.Service.Place`:

- **Sent twice, ordered once.** The order stores the cart token's SHA-256 (`orders.cart_token_hash`, unique). When the cart is gone, before or
  while waiting for its lock, `alreadyPlaced` looks for the order of that token and website and answers it again (201). TINGO's own
  checkout still answers `cart_empty`.
- **Access key** = HMAC of the cart token, so the repeated answer has it too although only its hash is stored.
- **`order_limit`** (429): more than 10 orders of one visitor (key + IP, in memory, asked right before stock is taken so failed tries don't
  count) or 60 of one website (counted in `orders`) in a minute. The second is a safety stop: it is read before the transaction, so orders at the same moment can pass together.
- **Emails** follow the website's two switches ([orders-emails.md](orders-emails.md#outbox-and-emails)).

## Error codes
| Code | Status | Meaning |
|---|---|---|
| `insufficient_stock`, `unavailable`, `cod_unavailable` | 409 (blocking) | Fix the cart before checkout (`cod_unavailable` only when no delivery option is left) |
| `currency_mismatch` | 409 on add / blocking in cart | An item in another currency than the cart's |
| `coupon_invalid`, `coupon_expired`, `coupon_exhausted`, `coupon_min_subtotal` | 409 at checkout / info in cart | Coupon doesn't apply |
| `shipping_method_changed` | info in cart | The chosen delivery option is unavailable; another one is used |
| `shipping_unavailable` | 409 | `PUT /store/cart/shipping` for an unavailable option |
| `total_changed` | 409 | The total or its currency changed since the customer saw it; the fresh cart is attached |
| `cart_empty` | 409 | Nothing to buy |
| `validation_failed` | 422 | `fields` holds per-field messages |
| `rate_limited` | 429 | `PATCH /store/cart/customer` and `PUT /store/cart/shipping`: 1 per second per IP, burst 30 (they can call UPS); on `/v1` per cart. Any `/v1` request: 10 per second per visitor of a website, burst 50. Both are counted in memory, per API instance |
| `invalid_api_key` · `api_key_off` · `origin_not_allowed` · `order_limit` | 401 · 403 · 403 · 429 | `/v1` only, see [api.md](api.md#shop-api-for-other-websites-v1) |

Verified against: branch `r-vendor-carrier`, 2026-12-29 (plan T: carrier setting); `s-shop-api` (plan S: shop API); the rest `q-ups-tracking` (plan Q)
