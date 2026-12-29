# O — Vendor currency

Status: **done**, live since 2026-12-29 ([PR #14](https://github.com/admondtamang/tingo-ecommerce/pull/14))
Touches: [data-model](../system/data-model.md), [api](../system/api.md), [cart-checkout](../system/cart-checkout.md),
[orders-emails](../system/orders-emails.md), [lists](../system/lists.md), [web](../system/web.md), [overview](../system/overview.md)

**TL;DR** — Each vendor sells in one currency, USD or NPR, picked by its owner on **Admin → Store page**. Products, cart, order,
emails and admin show that currency. A cart holds one currency at a time; there are no exchange rates. Orders remember their currency.
Migration 00014: one column each on `vendors`, `orders` and `products`.
Checked against: commits `fa4ef1b` (Yangla products) and `629a6e1` (plan N), 2026-12-29.

## Goal
Yangla sells its tees at Rs 1,200, the price on its own site, instead of a converted $8.00. Every order is paid in cash on delivery,
so the amount on screen is the amount handed over.

## Approaches
| | Approach | Trade-off | |
|---|---|---|---|
| A | One currency per cart | A TINGO shopper buying from a USD and an NPR vendor places two orders | **Picked** |
| B | Mixed cart with one total per currency | Every total in cart, order, email and admin becomes a list | Too much for what it adds |
| C | Convert everything at checkout | Needs a rate source, and the vendor may receive less than its price | Does not fit cash |

## Answered
Q1. A vendor with live products switches currency. What happens to the prices? → **The products are hidden (draft) until the vendor
enters new prices.** Nothing can sell at a wrong number: $8.00 never becomes Rs 8. Rejected: multiplying prices by a rate the vendor
types in, which keeps products live but gives uneven prices (Rs 1,190.40).

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | Currencies | USD and NPR. Both have 100 minor units, so `*_cents` columns keep their meaning (paisa for NPR). Another one is a line in Go, a line in TypeScript and a change to the CHECKs. One without cents (JPY) needs more work |
| 2 | Where it lives | `vendors.currency` decides what the store, cart and checkout use. `products.currency` records what the price was typed in. *Added during the build:* a hidden product keeps its price number, so without it, republishing one without retyping would sell an $8.00 tee at Rs 8 |
| 3 | Orders | `orders.currency` is a snapshot, so old orders stay right after a switch |
| 4 | Cart | No column. The cart's currency is that of its first line; an empty cart is USD |
| 5 | Adding another currency | Refused: 409 `currency_mismatch`. The shopper can start a new cart with that item instead |
| 6 | A cart that is mixed anyway | Possible after a sign-in merge or a vendor's switch. Nothing is dropped: items in the other currency are flagged, left out of the totals, and block checkout until removed. A product hidden by the switch reads "no longer available", at its old price in its old currency |
| 7 | Who switches | The vendor's owners, and super admins. Not staff: it hides the shop's products |
| 8 | COD fee | Reset to 0 by a switch, because its number means something else now. The page says so |
| 9 | UPS | USD vendors only (UPS quotes are read as USD). A switch to NPR turns it off, and it cannot be turned on again |
| 10 | Coupons | Percent coupons without a minimum work in any currency. Fixed amounts and minimums are in USD, so those coupons are refused on an NPR cart |
| 11 | Format | `$74.00` as today; `Rs 1,200`, and `Rs 1,200.50` when there are paisa |
| 12 | Sorting by price or total across vendors | Groups by currency first, then amount. Rs 1,200 is not "more" than $74 |

## Design

```mermaid
flowchart TD
    owner[Owner: Store page] -->|"PUT /currency"| sw["One transaction, vendor row locked:<br/>currency, COD fee = 0, UPS off,<br/>active products → draft"] --> v[(vendors.currency)]
    v --> p[Product price shown in that currency]
    p --> add{Add to cart:<br/>same currency as the cart?}
    add -- "yes, or empty" --> cart[Cart, totals.currency]
    add -- no --> no[409 currency_mismatch]
    no -- "Start a new cart" --> rep["same request with replace_cart"] --> cart
    cart --> co[Checkout] --> o[(orders.currency)]
    o --> view[Order page, emails, admin]
```
Edges: Store page → switch transaction → `vendors.currency` → product prices → add to cart; same currency → cart; other currency →
409 → optional `replace_cart` → cart; cart → checkout → `orders.currency` → order page, emails, admin.

### Schema (migration 00014)
```sql
ALTER TABLE vendors ADD COLUMN currency text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'NPR')),
    ADD CONSTRAINT vendors_ups_usd CHECK (currency = 'USD' OR NOT ups_enabled);
ALTER TABLE orders  ADD COLUMN currency text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'NPR'));
-- Added during the build (decision 2): what the price was typed in.
ALTER TABLE products ADD COLUMN currency text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'NPR'));
```
Existing rows are USD, which is what they are. The old code keeps working with the columns, so migrate first, then deploy. Down drops all three:
safe only while no vendor sells in NPR, because the numbers would read as dollars.

### API
| Route | Change |
|---|---|
| `PUT /admin/vendors/:vendor/currency` (new, owners) | `{currency}` → the vendor, plus `hidden_products`. Same currency: changes nothing. Unknown: 422 on `currency` |
| `POST /store/cart/items` | Optional `replace_cart: true` empties the cart and adds the item, in one transaction. Without it, another currency answers 409 `currency_mismatch` with the cart |
| `POST /store/checkout` | Optional `expected_currency`. If it differs: 409 `total_changed`. Covers a page left open while the vendor switched to the same number in another currency |
| `POST`, `PUT /admin/vendors/:vendor/products` | Optional `currency`: the one the price was typed in. If the vendor has switched since: 409 `currency_changed`. Covers a product form left open in another tab. A `PUT` without it gets the same 409 when the stored price is in the old currency |
| `PUT /admin/vendors/:vendor/shipping` | 422 on `ups_enabled` for an NPR vendor. Optional `currency`, the one the fee was typed in: 409 `currency_changed` after a switch |
| Responses | `currency` added to store products, cart items, vendor details, `/admin/me` vendors, admin product and order lists, order details and account orders. `totals.currency` already exists and stops being always `"USD"` |

### Go
- `cart.Money(cents, currency)`: the currency becomes a required argument, so the compiler lists all callers (calculator, checkout, emails).
- `cart.Calculate`: takes the currency from the first line; other-currency lines get a blocking `currency_mismatch`, with no share in the
  subtotal, vendor groups or shipping. It stays the only place totals are computed.
- `couponDiscount`: gets the currency. A USD-amount coupon on an NPR cart is `coupon_invalid`: "WINTER20 only works on orders in USD."
- `ListCartLines` reads price, status and currency in one statement, so a checkout during a switch sees all old values or all new ones.
- The `Analytics*` queries add up money across vendors, but nothing calls them and there is no report screen. Left alone, with a comment
  that they need `GROUP BY currency` before use.

### Web
| File | Change |
|---|---|
| `lib/format.ts`, `lib/types.ts` | `money(cents, currency)`, required, so the type check lists every screen. `Currency = "USD" \| "NPR"` |
| `components/admin/store-page-view.tsx` | Currency section for owners, with a confirmation that names the consequences. COD fee label in the vendor's currency. No UPS section for NPR |
| `components/admin/product-form-view.tsx` | "Price (NPR)" instead of the fixed "Price (USD)" |
| `components/product-purchase.tsx` | The 409 offers "Start a new cart" and "Go to cart" |
| `components/cart-view.tsx` | Flagged items show their own currency, the message and Remove |
| `components/storefront.tsx` | Price sort by currency, then amount |
| Admin coupons | Labels say the amounts are USD |

What a shopper on TINGO sees:
```
  White Tee                                Rs 1,200
  Your cart is in USD. Finish that order first, or start a new cart in Rs.
  [ Start a new cart ]   [ Go to cart ]
```
What an owner sees:
```
  Currency   ( ) US dollar ($)   (•) Nepalese rupee (Rs)
  Switching hides your 4 products until you enter new prices, sets your
  delivery fee to 0 and turns off UPS.
  [ Switch to Rs ]
```

## Not in scope
- Exchange rates, or showing prices in the shopper's own currency.
- Currencies other than USD and NPR, coupons in NPR, UPS for NPR vendors.
- Lakh grouping (Rs 1,00,000). Amounts use 1,234,567, as today.

## Tests
- Unit: `Money` in both currencies; `Calculate` with an NPR cart, a mixed cart (totals exclude flagged items, checkout blocked) and an
  empty cart; coupons: percent works, fixed and minimum are refused on NPR.
- Go, real Postgres: switching (products hidden, fee 0, UPS off, staff refused, another org's vendor 404); add refused, then
  `replace_cart`; sign-in merge of an NPR guest cart into a USD account cart loses nothing; order, email and admin show Rs; an old order
  stays USD after a switch; `expected_currency` and `currency_changed` guards; checkout and switch at the same time.
- Existing USD tests pass without changes to their amounts, except Yangla's.
- Browser, desktop and phone: switch Yangla, reprice, buy on its own site and on TINGO, the two-currency refusal, order page and email.

## Steps
O1 migration, `Money`, order snapshot → O2 calculator, coupons, cart rules → O3 switch endpoint and guards → O4 store pages →
O5 admin pages → O6 Yangla in the demo data (NPR, Rs 1,200), browser checks, docs → O7 go live: migrate, deploy, then Yangla's owner
switches and enters prices.

Built on `n-vendor-themes`, which already uses migration 00013 and edits the same Store page, plus `yangla-products`.

## Docs to update when done
- [x] system/data-model.md (two columns), api.md (routes, fields), cart-checkout.md (currency rule, error codes)
- [x] system/orders-emails.md, lists.md (sort rule), web.md, overview.md ("currency USD" line)
- [x] CLAUDE.md money rule: amounts are minor units of the vendor's or the order's currency
- [x] PLAN.md row
