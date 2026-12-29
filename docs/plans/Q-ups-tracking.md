# Q — UPS settings in the admin, order tracking

Status: **done** (approved 2026-12-29). Changed while building, at the user's request: nothing in the database or the API is named
after UPS, because other delivery companies may follow.
Touches: [data-model](../system/data-model.md), [api](../system/api.md), [cart-checkout](../system/cart-checkout.md),
[orders-emails](../system/orders-emails.md), [web](../system/web.md), [overview](../system/overview.md), [DEPLOY](../DEPLOY.md).

## Goal
A super admin types the UPS credentials into Admin → Shipping; UPS quotes at checkout (plan I) then work without a
release. Vendors add a UPS tracking number to a package, and the shopper's order page shows where every package is.

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | Where the credentials live | New table `shipping_carriers`, one row per delivery company, read on every cart load: a change applies at once on every API instance (one small extra query). Replaces `UPS_CLIENT_ID`, `UPS_CLIENT_SECRET`, `UPS_ACCOUNT_NUMBER`, `UPS_ENV`. `UPS_BASE_URL` stays for tests and is still refused in production. |
| 1b | Other companies later | A new row and a new client in `internal/shipping`; no schema change, because `credentials` is encrypted JSON whose fields depend on the carrier. Not built: a carrier interface for one carrier. `vendors.ups_enabled` (plan I) kept its name here: renaming it in one release would break the running version. [Plan T](T-vendor-carrier.md) replaces it in two. Also corrected there: another company does need one small migration, for the CHECKs on `shipping_method`. |
| 2 | The credentials | All of them, AES-256-GCM with `SETTINGS_KEY` (32 random bytes, base64, server environment). A copy of the database alone does not reveal it. No key: nothing can be saved, the rest of the shop works. Lost key: type the credentials in again. |
| 3 | Never shown | No answer contains the secret, encrypted or not; the audit log stores the path, never the body. |
| 4 | Checked before saving | Sign-in, a sample quote and a tracking lookup. UPS refuses any of them: nothing is saved and UPS's message is shown. |
| 5 | Who | Super admins, not while acting as a vendor (`/admin/platform/*` rules). |
| 6 | Tracking number | One per package (`vendor_orders`), with its carrier; any order, optional. `1Z` + 16 letters or digits. Editable while the order is pending or out for delivery. |
| 7 | Status | The vendor still moves the order (cash has to be collected). UPS's status is shown next to it and changes nothing. |
| 8 | When UPS is asked | Only when someone opens the order and the last answer is over 30 minutes old. One request per package, even with many readers. UPS down: last known status stays, next try after 2 minutes. Never again after delivery or cancellation. |
| 9 | Dollar shops only | Unchanged: UPS at checkout needs a USD vendor with "Ship with UPS" and a ship-from address. |

## Design

### Saving the credentials
```mermaid
sequenceDiagram
    participant A as Super admin
    participant S as API
    participant U as UPS
    participant DB as Postgres
    A->>S: PUT /admin/platform/settings/carriers/ups
    S->>U: sign in, sample quote, tracking lookup
    alt UPS refuses
        S-->>A: 422 carrier_refused + UPS's message (nothing saved)
    else UPS does not answer
        S-->>A: 503 carrier_unavailable (nothing saved)
    else ok
        S->>DB: shipping_carriers (encrypted)
        S-->>A: 200, without the secret
    end
```
Text: admin → API → UPS (3 checks) → database. Next cart load reads the row → UPS offered.

### Reading tracking
```mermaid
sequenceDiagram
    participant W as Order page (shopper or vendor)
    participant S as API
    participant DB as Postgres
    participant U as UPS
    W->>S: GET order
    S->>DB: UPDATE vendor_orders SET tracking_next_check_at = +2 min WHERE due (one reader wins)
    opt this reader won
        S->>U: GET /api/track/v1/details/{number} (4 s at most)
        S->>DB: store the answer, next check +30 min (none once delivered)
    end
    S-->>W: order with each package's status and tracking
```
Text: page → API → claim in the database → UPS (winner only) → database → page.

### Schema (migration 00016)
| Table | Column | |
|---|---|---|
| `shipping_carriers` (new) | `carrier` | primary key, `ups` |
| | `environment` | `test` or `production` |
| | `credentials` | bytea, encrypted JSON |
| `vendor_orders` | `tracking_carrier`, `tracking_number` | text, both or neither |
| | `tracking` | jsonb: the carrier's last answer |
| | `tracking_next_check_at` | null: don't ask |

Down drops the table and the columns: the credentials and tracking numbers are lost, orders are not touched.

### API
| Route | |
|---|---|
| `GET /admin/platform/settings/carriers/ups` | `CarrierSettings` |
| `PUT /admin/platform/settings/carriers/ups` `{client_id, client_secret, account_number, environment}` | `CarrierSettings`. An empty `client_secret` keeps the saved one. 422 fields; 422 `carrier_refused`; 503 `carrier_unavailable`; 503 `settings_key_missing` |
| `DELETE /admin/platform/settings/carriers/ups` | UPS off: `CarrierSettings` with nothing saved |
| `PUT /admin/vendors/:vendor/orders/:id/tracking` `{carrier, tracking_number}` | `AdminOrderDetail`. `""` removes it. Spaces and case don't matter. 422 on `tracking_number`; 409 `order_final` |
| `GET /admin/vendors/:vendor/orders/:id` | + `tracking: Tracking \| null` |
| `GET /store/orders/:number` | `vendor_orders[]` + `tracking: Tracking \| null` |

```ts
type Carrier = "ups";
interface CarrierSettings {
  carrier: Carrier;
  can_save: boolean;      // false: the server has no SETTINGS_KEY
  secret_saved: boolean;  // true: UPS is on. false: nothing saved, or the saved secret can't be read any more
  client_id: string;      // "" when nothing is saved
  account_number: string;
  environment: "test" | "production";
}
interface Tracking {
  carrier: Carrier;
  number: string;
  url: string;               // the package's page on ups.com
  status: string;            // the carrier's words, "" until it has a scan
  delivered: boolean;
  location: string;          // "Louisville, KY, US" or ""
  scanned_at: string | null; // time of the last scan
  expected: string | null;   // "2026-12-31"
}
```

### Web
| Screen | Change |
|---|---|
| Admin → Shipping | A UPS card above the standard package: on or off, client ID, secret (never filled in), account number, live or test, "Check and save", "Turn off UPS" |
| Vendor order | A tracking card: number, save, UPS's last status |
| Shopper's order page | The heading, payment line and amount follow the real status; one line per package with its status; UPS packages add the last scan, expected date and a ups.com link |

## Not in scope
Buying UPS labels, other UPS services, a "your package shipped" email, other couriers, paying for UPS orders online,
UPS for rupee shops (needs an exchange rate).

## Tests
- UPS client against a fake UPS: check passes; sign-in refused; quote refused; tracking refused; UPS down; tracking
  answers (in transit, delivered, unknown number); an expired token is replaced.
- Encryption: round trip, wrong key, changed bytes.
- Real Postgres: save, use at checkout without a restart, empty secret keeps the old one, turn off, secret in no answer and
  not in plain text in the database, vendors and acting super admins refused, no `SETTINGS_KEY`.
- Tracking: format, clear, final order, another vendor's order, one UPS request for many readers, UPS down keeps the
  last status, a number changed while UPS was answering.
- Browser, desktop and phone: the UPS card, tracking card, order page in each state.

## Steps
Q1 migration + UPS client → Q2 settings API → Q3 tracking API → Q4 web → Q5 docs, browser checks.

## Docs to update when done
- [x] system/data-model.md, api.md, cart-checkout.md, orders-emails.md, web.md, overview.md
- [x] DEPLOY.md, `.env.example`, `deploy/.env.example`
- [x] PLAN.md row
