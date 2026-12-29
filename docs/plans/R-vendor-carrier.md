# R — Generic carrier setting on vendors (`ups_enabled` → `shipping_carrier`)

Status: **draft**
Touches: [data-model](../system/data-model.md), [api](../system/api.md), [cart-checkout](../system/cart-checkout.md), [DEPLOY](../DEPLOY.md).

## Goal
No column is named after a delivery company. A vendor stores **which** company it ships with, not a yes/no for UPS.
Nothing changes on screen, and no shop goes down during the two releases.

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | New shape | `vendors.shipping_carrier text`: `ups`, or NULL when the vendor only delivers itself. Same values as `shipping_carriers.carrier` and `vendor_orders.tracking_carrier`. |
| 2 | Rejected: `carrier_enabled boolean` | Smallest rename, but a second company would need another column. |
| 3 | Rejected: table `vendor_carriers` | Several companies per vendor. Nothing needs it: checkout has one carrier option. |
| 4 | Dollar rule | Moves to `vendors_carrier_currency`: `ups` needs USD. It names the company as a value, because the limit is UPS's: a Nepali company could serve rupee vendors. |
| 5 | Why two releases | CI migrates first and deploys after, so the running version always meets the new schema. It names `ups_enabled` in every query that reads a whole vendor row (sqlc expands `SELECT *`): dropping the column in one step breaks the shops until the deploy ends, and after any rollback. |
| 6 | Keeping both columns in step | A trigger, from release 1 to release 2 only. A setting saved by the old version (during the release, or after a rollback) is not lost. |
| 7 | How release 1 stops naming a column that still exists | `backend/db/pending_drops.sql` (`ALTER TABLE vendors DROP COLUMN ups_enabled;`), listed after the migrations in `sqlc.yaml`. Only sqlc reads it; the database never does. |
| 8 | Admin tabs left open over release 1 | They still send `ups_enabled`. A PUT without `shipping_carrier` answers 422 "Reload the page", instead of silently turning UPS off. |

## Design
```mermaid
sequenceDiagram
    participant DB as Postgres
    participant O as Live version (ups_enabled)
    participant N as Release 1 (shipping_carrier)
    Note over DB: Release 1: migration 17 adds shipping_carrier, copies the values, starts the trigger
    O->>DB: reads and writes ups_enabled
    DB->>DB: trigger copies it to shipping_carrier
    Note over N: deployed
    N->>DB: reads and writes shipping_carrier
    DB->>DB: trigger copies it to ups_enabled (for a rollback)
    Note over DB: Release 2: migration 18 drops the trigger and ups_enabled
    N->>DB: unchanged, it never names ups_enabled
```
Text: add and copy → both versions work → deploy → old column has no reader → drop.

### Schema
| Release | Migration | Up | Down |
|---|---|---|---|
| 1 | `00017_vendor_shipping_carrier.sql` | add `shipping_carrier`, fill it from `ups_enabled`, `vendors_carrier_currency`, trigger `vendors_sync_carrier` | drop all of it; `ups_enabled` is still correct |
| 2 | `00018_drop_ups_enabled.sql` | drop the trigger, its function and `ups_enabled` (Postgres drops `vendors_ups_usd` with it) | add the column, fill it from `shipping_carrier`, `vendors_ups_usd`, the trigger |

### API
| Route | Before | After |
|---|---|---|
| `GET /admin/vendors/:vendor` | `ups_enabled: boolean` | `shipping_carrier: "ups" \| null` |
| `PUT …/shipping` | `ups_enabled: boolean` | `shipping_carrier: "ups" \| ""` (`""` = none); 422 on `shipping_carrier` when it is missing, unknown, has no ship-from address, or the vendor sells in NPR |

### Web
`store-page-view.tsx` and `lib/types.ts` only. The checkbox stays "Ship with UPS": it is the only company there is.

## Not in scope
- The *values* `ups` in `carts.shipping_method` and `orders.shipping_method`. Their CHECK allows only `cod` and `ups`, so a
  second company needs one small migration there. Plan Q and data-model.md say "no schema change"; release 1 corrects both.
- Choosing between companies, or several per vendor.

## Tests
| What | How |
|---|---|
| Live version works on the new schema | its own full suite, with migration 17 added. Tried on 2026-12-29: 118 passed, 0 skipped |
| Release 1 works before and after the drop | its full suite twice: as is, and with migration 18 added |
| Release 1 never names the old column | no `ups_enabled` in `internal/db`; release 2 generates identical code. Tried on 2026-12-29: both hold |
| Both columns stay in step | one Go test: write each column, read the other, currency switch. Tried in SQL on 2026-12-29: holds. Removed in release 2 |
| Old admin tab | PUT with `ups_enabled` only → 422, nothing changed |
| Migrations | 17 and 18: up, down, up, with a vendor that has UPS on |
| Screens | Store page: UPS on, off, no address, rupee shop; UPS at checkout. Desktop and phone |

## Steps
| Step | Contents | Goes live |
|---|---|---|
| R1 | Migration 17, `pending_drops.sql`, queries, Go, web, tests, docs | first pull request |
| Check | Live site, then leave it for a day. Until R2, `vercel rollback` works as usual | — |
| R2 | Migration 18, delete `pending_drops.sql` and the sync test, restore `sqlc.yaml`. No other code | second pull request |

After R2 the version before R1 can't run any more. A rollback on Vercel goes one version back, to R1, which works.

## Docs to update when done
- [ ] `data-model.md` (vendors row, `shipping_carriers` row), `api.md`, `cart-checkout.md`
- [ ] `DEPLOY.md`: how to drop a column (add → stop naming it with `pending_drops.sql` → drop in the next release)
- [ ] `plans/Q-ups-tracking.md` decision 1b
- [ ] PLAN.md row
