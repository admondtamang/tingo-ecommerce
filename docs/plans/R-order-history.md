# R — Order history, delivery emails, customer history, primary order

Status: **done** (approved 2026-12-29, branch `r-order-history`)
Touches: [orders-emails](../system/orders-emails.md), [data-model](../system/data-model.md), [api](../system/api.md),
[lists](../system/lists.md), [web](../system/web.md)

**TL;DR**
- Source: one WooCommerce + Dokan order screen (a paid order split over two vendors), read 2026-12-29.
- Compared with: `origin/main` @ `69d90ee` (plans A–Q merged).
- Copies 6 things: order timeline, private notes, delivery emails, visible failed emails with "Send again", customer history, the
  primary order with its sub-orders.
- Migration: 00017. New routes: 3. New email topic: 1.

## Goal
The vendor's order page shows what happened to an order, who did it and which emails went out. Shoppers with an email address
hear when their package leaves or is cancelled. Before sending a cash order, the vendor sees how this customer's earlier orders ended.

## What the WooCommerce order showed
| WooCommerce | Tingo on `main` | Verdict |
|---|---|---|
| Order notes: every status change and tracking number, with its time | Only the current status and `updated_at`. `admin_audit` covers super admins only and stores the path, not the new status | **Copy** (R1, R3) |
| Private notes by staff | None; `orders.note` is the shopper's own | **Copy** (R3) |
| "Completed order" email to the customer | Nothing after the confirmation (3 topics, `orders-emails.md`) | **Copy** (R2) |
| A failed email is written on the order | `outbox.last_error` and a log line (`notify/worker.go:113`); no screen shows it | **Copy** (R3), without the raw error |
| "Send order details", "Resend new order notification" | None | **Copy** for failed emails (R3) |
| Customer history: orders, revenue, average | None | **Adapt**: how earlier orders ended, which is what matters for cash on delivery (R4) |
| "View other orders" | Order search covers number, name and email, not phone (`orders.sql:62`) | **Copy**, needs phone search (R4) |
| Primary order with a "Sub orders" table; each sub-order lists its "Related orders" | `orders` and `vendor_orders` hold the same split, but no admin screen shows the whole order | **Copy** (R5), super admins only |
| Refund, per line | Cancel the whole package; `collected` is final | Separate plan |
| Edit the address after the order | None: only status and tracking can change | Separate plan |
| Add an order by hand | None | Separate plan |
| Status is a free dropdown | Only allowed moves, under a row lock (`admin/handler.go:43`) | Tingo is better, keep |
| Tracking on the parent order, the same number saved twice; both vendor sub-orders say "No shipment added" yet are Completed | One number per package, with the carrier's live status (plan Q) | Tingo is better, keep |
| Every note has a Delete link, status changes included | — | Don't copy: history is insert-only |
| Custom fields, attribution, download permissions | — | Don't copy: no use for them here |

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | What is stored | New table `order_events`: status changes, tracking changes, notes. Written in the same transaction as the change, so a change without its event can't exist |
| 2 | What is not stored | "Placed" comes from `created_at`; emails are read from `outbox`, which nothing prunes. Old orders therefore show both at once, without a backfill |
| 3 | Who did it | `actor_id` plus a copy of the name. Vendors see "TINGO admin" for a super admin, also while acting as the vendor |
| 4 | Change or delete an event | Never. No route does it |
| 5 | Notes | Private: the vendor's members and super admins. At most 1,000 characters. Never in an email or in the shopper's order |
| 6 | Delivery emails | One per package, when it goes **out for delivery** (cash to have ready, tracking link if there is one) and when it is **cancelled** (nothing to pay). None for `collected`: the shopper was at the door (confirmed 2026-12-29) |
| 7 | Tracking number added after dispatch | Sends the "on its way" email again, now with the number. Saving the same number again: no event, no email |
| 8 | The order changed before the email left | The worker compares the status in the payload with the current one; if they differ the email is dropped as `superseded`. No "on its way" after a cancel |
| 9 | Order link in the email | Must open the site the order was placed on, or a guest gets "Order not found". Today that site is only in the confirmation's payload; it moves to a new column `orders.site`, filled from old payloads by the migration |
| 10 | Failed emails | Vendors see "Not sent" and "Send again". The mail server's raw error is shown to super admins only: it can name internal services |
| 11 | How long to retry | 8 attempts give up after about 11 minutes (5+10+…+320 s), so a longer mail outage loses the email. `maxAttempts` becomes 56: about 24 hours, at most 30 minutes apart. Invalid payloads still fail at once |
| 12 | Same customer (owners and staff both see it) | Same account, or same email, or same last 10 digits of the phone. Only this vendor's orders. Shown as a hint ("same phone or email"): guests can type any number |
| 13 | "Came back" | A package cancelled after it was out for delivery, read from `order_events`. Counts from this release on |
| 14 | Primary order | A read-only page for super admins. Status and tracking stay on the package: each vendor collects its own cash |
| 15 | Who sees the other packages | Super admins only, and not while acting as a vendor. A vendor's screens never show another shop's sales |
| 16 | "All orders" list | Stays one row per package; the package page links to its primary order |

## Design

### Changing a status
```mermaid
sequenceDiagram
    participant V as Vendor
    participant S as API
    participant DB as Postgres
    participant K as Worker
    participant C as Shopper
    V->>S: PATCH order {status: out_for_delivery}
    S->>DB: BEGIN, lock vendor_orders row
    S->>DB: UPDATE status, INSERT order_events
    opt the order has an email
        S->>DB: INSERT outbox email.package_status
    end
    S->>DB: COMMIT
    S-->>V: order with its timeline
    K->>DB: claim outbox row
    alt status still the same
        K->>C: "Your package is on its way"
    else it changed
        K->>DB: dead, superseded
    end
```
Text: vendor → API → one transaction (status, event, outbox) → vendor sees the timeline; worker → status check → email.

### An email on the timeline
```mermaid
stateDiagram-v2
    [*] --> Sending: pending, 0 attempts
    Sending --> Sent: done
    Sending --> Retrying: failed
    Retrying --> Sent: done
    Retrying --> NotSent: 56 attempts
    NotSent --> Sending: Send again
```
Text: Sending → Sent, or → Retrying → Sent / Not sent; Not sent → "Send again" → Sending.
"Sent" means the mail server took it. A later bounce is not seen.

### Schema (migration 00017)
```sql
CREATE TABLE order_events (
    id              bigserial PRIMARY KEY,
    vendor_order_id uuid NOT NULL REFERENCES vendor_orders (id) ON DELETE CASCADE,
    kind            text NOT NULL CHECK (kind IN ('status', 'tracking', 'note')),
    was             text NOT NULL DEFAULT '',   -- status or tracking number before; '' = none
    value           text NOT NULL DEFAULT '',   -- status or number after, or the note
    actor_id        uuid REFERENCES users (id) ON DELETE SET NULL,
    actor_name      text NOT NULL,              -- copy: survives a deleted account
    by_admin        boolean NOT NULL DEFAULT false,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_events_vendor_order_idx ON order_events (vendor_order_id, id);

ALTER TABLE orders ADD COLUMN site text NOT NULL DEFAULT '';   -- '' = STORE_URL
UPDATE orders o SET site = x.payload->>'site' FROM outbox x
WHERE x.topic = 'email.order_confirmation' AND x.payload->>'order_id' = o.id::text AND x.payload->>'site' <> '';

CREATE INDEX outbox_order_idx ON outbox ((payload->>'order_id'));
CREATE INDEX orders_email_idx ON orders (email);
CREATE INDEX orders_phone_idx ON orders ((right(regexp_replace(phone, '\D', '', 'g'), 10)));
```
Down drops all of it: the timeline and notes are lost, orders are not touched. The running version ignores the new
table and column, so the migration can go out before the code; an order placed between the two has `site = ''`, and its delivery
emails link to `STORE_URL`.

Checked 2026-12-29 on Postgres 16, on top of migrations 00001–00016 with 20,000 orders: it applies, fills `site`, and the
customer and email lookups use these indexes. The outbox index has no `WHERE` on purpose: with one, a query that
doesn't repeat the condition scans the whole table.

### API
| Route | |
|---|---|
| `GET /admin/vendors/:vendor/orders/:id` | + `timeline`, `customer_history` |
| `PATCH /admin/vendors/:vendor/orders/:id` | Unchanged request. Also writes the event and the email |
| `PUT /admin/vendors/:vendor/orders/:id/tracking` | Unchanged request. Also writes the event; email as in decision 7 |
| `POST /admin/vendors/:vendor/orders/:id/notes` `{text}` (new) | `AdminOrderDetail`. 422 on `text`: empty or over 1,000 characters. Allowed on final orders |
| `POST /admin/vendors/:vendor/orders/:id/emails/:email/retry` (new) | `AdminOrderDetail`. `UPDATE … WHERE status = 'dead'`, so a double click sends once. 409 `email_not_failed`; 404 for another order's email |
| `GET /admin/platform/orders/:number` (new) | `Order`, the shape of the shopper's order page. 404 for vendors, 403 while acting as a vendor |
| `GET …/orders?q=` (vendor and platform) | Also finds a full phone number (7 digits or more), by its last 10 digits: spaces, dashes and the country code don't matter. Part of a number finds nothing |

```ts
type TimelineEntry =
  | { kind: "placed"; at: string }
  | { kind: "status"; at: string; by: string; from: VendorOrderStatus; to: VendorOrderStatus }
  | { kind: "tracking"; at: string; by: string; from?: string; to?: string } // absent: no number
  | { kind: "note"; at: string; by: string; text: string }
  | {
      kind: "email"; at: string; id: number;
      email: "order_confirmation" | "vendor_new_order" | "package_status";
      status?: VendorOrderStatus; // package_status: what it tells the shopper
      state: "sending" | "retrying" | "sent" | "not_sent" | "superseded";
      error?: string; // super admins only
    };
interface CustomerHistory { // this vendor's other orders
  orders: number; collected: number; cancelled: number; open: number; came_back: number; // came_back is part of cancelled
}
interface VendorOrder { id: string; /* new, the rest is unchanged */ }
```

### Web
| Screen | Change |
|---|---|
| Vendor order | **History** card under the items, newest first: icon, text, who, when. "Send again" on a failed email. A note box on top |
| Vendor order, customer card | "4 earlier orders: 3 collected, 1 came back" and "See their orders" (the list with `?q=<phone, else email>`). None: "No other orders from this customer" (a later order may exist, so "first" could be wrong) |
| Vendor order, tracking card | Hint while pending: "Add the number before you mark the order out for delivery, and the customer's email will include it." |
| Primary order (new), `/admin/platform/orders/[number]` | Customer, addresses, all items, order totals, payment status, **Packages** card |
| Packages card | Vendor, status, items, total, tracking, link to the package. Also on each package's page for super admins, with a link to the primary order |
| Orders lists | Search placeholder names phone |
| Shopper's order page | "We sent a confirmation to …" (`order-view.tsx:63`) becomes "Your confirmation goes to …": the page can't know whether it was sent |

### Background jobs / emails
| Topic | Payload | Sent to |
|---|---|---|
| `email.package_status` (new) | `{order_id, vendor_id, status}` | The shopper, only if an email was given |

## Not in scope
- Refunds and returns, editing an address, adding an order by hand: each needs its own plan.
- Notes the shopper can see, SMS or WhatsApp messages, bounce handling, a screen listing every failed email.
- Giving the coupon back on cancel (open decision in PLAN.md).

## Tests
- Real Postgres: each status change and tracking change writes one event with the right actor; a refused move writes none;
  10 concurrent cancels write one event and one email; saving the same number again writes nothing.
- Emails: out for delivery and cancelled, with and without tracking, USD and NPR, two vendors (one email per package, only
  that package's amount), no email address, `superseded`, link to `orders.site`, 56 attempts.
- Access: another vendor's order, notes and emails answer 404; `error` absent for vendors; notes absent from `GET /store/orders/:number`.
- Send again: twice at once queues one email; a sent email answers 409.
- History: `+977 980-0000000` and `9800000000` are one customer; another vendor's orders are not counted.
- Primary order: package totals add up to the order total; 404 for a vendor, 403 while acting, 404 for an unknown number.
- Browser, desktop and phone: an order with no events, one with 20 events and a 1,000-character note, a failed email, orders
  with one and with two vendors.

## Steps
R1 migration, events → R2 delivery emails, retry window → R3 timeline, notes, send again → R4 customer history, phone search → R5 primary order → R6 docs.

## Docs to update when done
- [x] system/orders-emails.md, data-model.md, api.md, lists.md, web.md
- [x] PLAN.md row
