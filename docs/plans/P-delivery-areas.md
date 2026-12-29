# P — Delivery fees inside and outside Kathmandu Valley

Status: **done** (approved and built on 2026-12-29)
Touches: [data-model](../system/data-model.md), [api](../system/api.md), [cart-checkout](../system/cart-checkout.md),
[orders-emails](../system/orders-emails.md), [web](../system/web.md)

**TL;DR** — A rupee vendor can charge one delivery fee everywhere, as today, or one fee inside Kathmandu Valley and another outside.
At checkout the shopper picks the area and sees both prices; the order, emails and admin show the area picked.
Migration 00015: one nullable column each on `vendors`, `carts` and `orders`.
Checked against: `main` @ `f089ebd`, 2026-12-29.

## Goal
A courier costs more outside the valley, and the vendor collects the fee in cash. The shopper should know the exact amount before
ordering, and the vendor should know which area was promised.

## What exists today
| Thing | Today | Where |
|---|---|---|
| Fee per vendor | One fee per order, 0 to 100,000 minor units (Rs 1,000), on **Admin → Store page → Shipping** | `vendors.cod_fee_cents`, `admin/profile.go` |
| Checkout | A "Delivery" section with one radio per option and its price | `cart/shipping.go`, `checkout-view.tsx` |
| Yangla | Fee is 0, so delivery shows as "Free" | live database |
| Product page | Always says "Free shipping & Cash on Delivery available at checkout." | `product-purchase.tsx:141` |
| Address form | Country starts as United States, also in a rupee shop | `address-fields.tsx`, `emptyAddress()` |

The last two are wrong as soon as a rupee shop charges for delivery, so they are part of this plan.

## Approaches
| | Approach | Trade-off | |
|---|---|---|---|
| A | The shopper picks the area, as two priced delivery options | A shopper can pick the wrong one. The vendor sees the area next to the address and can call | **Recommended** |
| B | Work the area out from the address | City is free text ("KTM", "Patan", "Thimi"), so some orders get the wrong fee and nobody notices | |
| C | Shopper picks one of 77 districts, and three count as the valley | A new required field on every Nepal address, and southern Lalitpur is outside the valley anyway | |

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | Setting | A checkbox, "Different fee outside Kathmandu Valley". Off: one fee everywhere, as today. On: the existing fee is the inside fee, and a second box holds the outside fee |
| 2 | Who can use it | Vendors that sell in rupees. UPS is only for USD vendors and a cart has one currency, so areas and UPS never meet |
| 3 | No default area | Nothing is picked for the shopper: a default of "inside" would undercharge everyone else. Until they pick, the delivery line says "Depends on your area" and the order cannot be placed |
| 4 | Several vendors in one cart | One choice for the whole order. A vendor with a single fee charges it in both areas |
| 5 | Wording | "Inside Kathmandu Valley" (Kathmandu, Lalitpur, Bhaktapur) and "Outside Kathmandu Valley" |
| 6 | Orders | `orders.delivery_area` is a snapshot, so a later fee change does not touch old orders |
| 7 | Vendor switches currency | The outside fee is removed together with the existing reset of the fee to 0 |
| 8 | Fee changes while a shopper is at checkout | Already covered: `total_changed` shows the new total before the order is placed |

## Design

```mermaid
flowchart TD
    v[Store page: inside fee, optional outside fee] --> c{Does any vendor in the cart<br/>have an outside fee?}
    c -- no --> one[One option: cash on delivery, one fee]
    c -- yes --> two[Two options: inside, outside]
    two --> p{Area picked?}
    p -- no --> wait["Delivery: depends on your area<br/>placing the order: 422 delivery_area"]
    p -- yes --> t[Fee added to the total]
    one --> t --> o[(orders.delivery_area)] --> s[Order page, emails, admin]
```
Edges: Store page → cart; no outside fee → one option → total; outside fee → two options → not picked → 422; picked → total → order →
order page, emails, admin.

### Schema (migration 00015)
```sql
ALTER TABLE vendors ADD COLUMN outside_valley_fee_cents bigint CHECK (outside_valley_fee_cents BETWEEN 0 AND 100000), -- NULL: one fee everywhere
    ADD CONSTRAINT vendors_valley_npr CHECK (currency = 'NPR' OR outside_valley_fee_cents IS NULL);
ALTER TABLE carts  ADD COLUMN delivery_area text CHECK (delivery_area IN ('inside_valley', 'outside_valley')); -- NULL: not picked
ALTER TABLE orders ADD COLUMN delivery_area text CHECK (delivery_area IN ('inside_valley', 'outside_valley')); -- NULL: no vendor used areas
```
All nullable, so the running version keeps working while the release migrates. Down drops the three columns.

### API
| Route | Change |
|---|---|
| `PUT /admin/vendors/:vendor/shipping` | `outside_valley_fee_cents`: a number, or null for one fee everywhere. 422 outside 0 to Rs 1,000, or for a USD vendor |
| `PUT /store/cart/shipping` | Optional `area`. 422 for an unknown one |
| Cart `shipping` | `area` (null until picked). With areas, `options` holds two `cod` entries, each with `area`, `total` and the fee per vendor |
| `POST /store/checkout` | 422 on `delivery_area` when the cart needs an area and none is picked |
| Order, account order and admin order details | `delivery_area` |

### Go
- `shippingOptions` builds the two COD options and `applyShipping` picks by method and area. `Calculate` stays the only place totals are computed.
- `cart.MethodName` takes the area, so emails read "Cash on delivery, inside Kathmandu Valley".
- The sign-in merge (`AdoptCartDetails`) keeps the guest's area; `SwitchVendorCurrency` clears the outside fee.

### Web
What the vendor sees on the Store page:
```
  Inside the valley (NPR)               [ 100 ]    0 for free delivery.
  [x] Different fee outside Kathmandu Valley
  Outside the valley (NPR)              [ 200 ]    0 for free delivery.
```
With the checkbox off there is only the first box, labelled "Delivery fee per order (NPR)".

What the shopper sees at checkout:
```
  Delivery
  ( ) Inside Kathmandu Valley                      Rs 100
      Kathmandu, Lalitpur and Bhaktapur. Cash on delivery.
  ( ) Outside Kathmandu Valley                     Rs 200
      Anywhere else. Cash on delivery.
```
| File | Change |
|---|---|
| `admin/store-page-view.tsx` | Checkbox and second fee |
| `checkout-view.tsx` | Area options, and the error when none is picked. A tap shows at once, before the server has answered |
| `cart-provider.tsx` | *Added during the build:* cart calls run one at a time, in order. A slow address save could otherwise answer after a pick and hide it |
| `order-summary.tsx` | "Depends on your area" instead of "Free", and "Total before delivery", while no area is picked (cart and checkout) |
| `order-view.tsx`, `admin/order-detail-view.tsx` | Area next to the delivery method |
| `product-purchase.tsx`, `app/layout.tsx` | No more fixed "free shipping"; the product page says the delivery fee is shown at checkout |
| `address-fields.tsx`, `checkout-view.tsx` | A blank address in a rupee cart starts with Nepal |

## Not in scope
- More areas (districts, provinces, other cities), fees by weight, or free delivery above an amount.
- Checking the picked area against the address.
- Remembering the area in the address book.

## Tests
- Unit: one fee; two fees with each area; none picked (no fee, no crash); two vendors where only one has areas; an area left on the cart
  after the vendor turned areas off.
- Go, real Postgres: save, clear, limits, USD vendor refused, currency switch clears it; checkout without an area 422; order, both emails
  and admin show the area; sign-in merge keeps it; fee changed during checkout → `total_changed`.
- Browser, desktop and phone, on Yangla's site and on TINGO: set the two fees, order with each area, try to order without picking.

## Steps
P1 migration, calculator, cart and checkout routes → P2 vendor setting → P3 checkout, cart, order pages, emails, product page wording →
P4 demo data, browser checks, docs.

After the release nothing changes for shoppers until a vendor enters fees: every vendor keeps its single fee.

## Docs to update when done
- [x] system/data-model.md, api.md, cart-checkout.md, orders-emails.md, web.md
- [x] PLAN.md row
