# Orders, emails and background jobs

## Vendor order status

Each vendor order moves on its own (`backend/internal/admin/handler.go` `transitions`).

```mermaid
stateDiagram-v2
    [*] --> pending: checkout
    pending --> out_for_delivery
    pending --> cancelled: restock
    out_for_delivery --> collected: cash received
    out_for_delivery --> cancelled: restock
    collected --> [*]
    cancelled --> [*]
```

- Other moves answer 409 `invalid_transition`.
- Cancel locks the vendor order row first, then restocks its items, so concurrent cancels restock once.
- The coupon use is **not** given back on cancel (open decision in PLAN.md).
- Order `payment_status` (computed, not stored): `collected` once every non-cancelled vendor order is collected,
  else `pending_collection`.

## Tracking
A vendor can put a tracking number on a package (`vendor_orders`) while it is pending or out for delivery. UPS is the only
carrier today. The carrier's status is shown next to the vendor's own status and never changes it: cash still has to be
collected by hand.

```mermaid
sequenceDiagram
    participant W as Order page (shopper or vendor)
    participant S as API
    participant DB as Postgres
    participant U as UPS
    W->>S: GET order
    S->>DB: UPDATE tracking_next_check_at = +2 min WHERE due and not cancelled
    opt this request claimed it
        S->>U: tracking lookup (4 s at most)
        S->>DB: store the answer; next check +30 min, none once delivered
    end
    S-->>W: order with status and tracking per package
```
Text: open the page → claim if the last answer is over 30 minutes old → ask UPS (one request, however many readers) → store → show.

- No background job: nobody looks, nobody asks. `Carriers.RefreshTracking` (`backend/internal/shipping/carriers.go`).
- UPS down or off: the last known status stays, and the page always has the number and the ups.com link. Next try after 2 minutes.
- A number UPS doesn't know yet is "no scans yet", not an error.
- An answer for a number the vendor has changed meanwhile is thrown away.

## Outbox and emails

```mermaid
sequenceDiagram
    participant TX as Checkout / auth transaction
    participant OB as outbox table
    participant WK as tingo worker (every 1 s)
    participant M as SMTP
    TX->>OB: INSERT {topic, payload} in the same transaction
    loop poll
        WK->>OB: SELECT … FOR UPDATE SKIP LOCKED
        WK->>M: send
        alt ok
            WK->>OB: status = done
        else error
            WK->>OB: attempts++, run_at = now + backoff (5 s doubling, max 30 min), dead after 8
        end
    end
```

| Topic | Sent to | When |
|---|---|---|
| `email.order_confirmation` | Customer (only if an email was given) | Checkout |
| `email.vendor_new_order` | Each vendor with a `notification_email` | Checkout |
| `email.password_link` | User | Forgot password, admin reset, member invite. The link token is created by the worker at send time, never stored in the outbox |

Templates: `backend/internal/notify/templates.go` (HTML + text). The confirmation shows items, totals, the
shipping method and cost, the shipping address, billing when it differs, and each package's shipping. The vendor email
shows that vendor's shipping share and method. When the shopper picked a delivery area, the method names it in both emails:
"Cash on delivery, inside Kathmandu Valley" (`cart.MethodName`). Every amount is in the order's currency (`orders.currency`), also after the
vendor switched to another: `$74.00`, `Rs 1,200` (`cart.Money`).

"View your order" links to the site the order was placed on: checkout stores the request's `Origin` (already checked by
`server.sameOrigin`) as `site` in the `email.order_confirmation` payload. Without `site` the link uses `STORE_URL`. A
guest's order key is kept in that site's localStorage, so the order opens only there.

## Background jobs (`tingo worker`)
| Job | Every | Does |
|---|---|---|
| Outbox processor | 1 s | Sends emails as above |
| Janitor | 1 h | Deletes guest carts idle 30 days, expired sessions, old password links |

Verified against: branch `q-ups-tracking`, 2026-12-29 (plan Q: carriers and tracking)
