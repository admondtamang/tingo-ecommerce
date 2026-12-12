# Cart and checkout

## Cart

The cart lives on the server (`carts`, `cart_items`). A guest is identified by an opaque `Cart-Token` (only its
SHA-256 is stored; the web keeps the raw token in localStorage). A signed-in shopper has one account cart; at sign-in
the guest cart merges into it (quantities summed, capped at 99; coupon and contact kept).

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
- unavailable (product not active, vendor inactive, stock 0) → `unavailable`
- quantity > stock → `insufficient_stock`
- product not `cod_eligible` or vendor `cod_enabled = false` → `cod_unavailable`

Then: subtotal; coupon (`coupon_invalid|expired|exhausted|min_subtotal` are reported but not blocking — the coupon just
doesn't apply); vendor groups; discount split per vendor (largest remainder); **shipping = 0** (free today);
`total = subtotal - discount + shipping`.

Response shape (`Cart` in `web/lib/types.ts`):
`{version, items[], item_count, coupon, totals{subtotal,discount,shipping,total,currency}, customer, vendors[], errors[]}`.

`customer` is a draft saved by `PATCH /store/cart/customer` (email, phone, name, address{line1,city,postal_code}, note)
so the checkout form survives reloads.

## Checkout (`POST /store/checkout`)

Body: `{email?, phone?, name, address{line1,city,postal_code}, billing?{name,line1,city,postal_code}, note?, payment_method:"cod"}`.
Email or phone is required; `billing` omitted = same as shipping.

```mermaid
sequenceDiagram
    participant W as Web
    participant S as checkout.Service.Place
    participant DB as Postgres
    W->>S: POST /store/checkout
    S->>S: normalize + validate (422 with field errors)
    S->>DB: BEGIN, SELECT cart FOR UPDATE
    S->>S: cart.Load + Calculate
    alt blocking errors
        S-->>W: 409 cart_invalid + fresh cart
    else coupon attached but no longer valid
        S-->>W: 409 coupon_* + fresh cart
    end
    loop items sorted by variant id (no deadlocks)
        S->>DB: UPDATE variants SET stock = stock - qty WHERE stock >= qty
    end
    S->>DB: UPDATE coupons SET used_count+1 WHERE used_count < max_uses
    S->>DB: INSERT orders, vendor_orders (one per vendor), order_items
    S->>DB: INSERT outbox (customer confirmation, vendor new-order)
    S->>DB: DELETE cart, COMMIT
    S-->>W: 201 Order (+ access_key for guests)
```

- A failed stock or coupon UPDATE rolls back and answers 409 with the fresh cart, so the UI shows what changed.
- Concurrency is tested: 20 concurrent checkouts for the last unit → exactly one order.
- Vendor order totals: `total = subtotal - discount share`; `commission = total × commission_bps / 10000`.

## Error codes
| Code | Status | Meaning |
|---|---|---|
| `insufficient_stock`, `unavailable`, `cod_unavailable` | 409 (blocking) | Fix the cart before checkout |
| `coupon_invalid`, `coupon_expired`, `coupon_exhausted`, `coupon_min_subtotal` | 409 at checkout / info in cart | Coupon doesn't apply |
| `cart_empty` | 409 | Nothing to buy |
| `validation_failed` | 422 | `fields` holds per-field messages |

Verified against: `main` @ 72155b4
