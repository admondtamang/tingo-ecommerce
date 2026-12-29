# U — OA design system on TINGO, vendor themes on their own

Status: **built** 2026-12-29 (U1–U6, on one branch), approved the same day with the defaults of A, B and C
Touches: [web](../system/web.md), [orders-emails](../system/orders-emails.md) (colours only), new page `docs/system/design.md`

**TL;DR** — TINGO's store, account pages and admin are rebuilt from the OA design system (33 components, themes Light, Dark and
Vineyard). The old Stitch look is deleted from TINGO. Vendor shops (`<slug>.yangla.store`) keep their own themes, in their own folder,
stylesheet and root layout. Lint refuses native controls and one-off colours, so CI enforces the system. Each UI task starts by checking
the artifact for new or changed components. No change to the API or the database.
Checked against: commit `8e4b98e`; artifact version `1798545880-d01c` (2026-12-29).

## Goal
One look and one set of components for everything TINGO owns, which stays in step with the design system as it grows. A vendor's shop
still looks like the vendor.

## Needs the owner's decision
| # | Question | If you just approve |
|---|---|---|
| A | **This repo is public; the artifact is shared only with named people.** Colours and component code become public in any case. May they? | Yes, but no file of the artifact is copied: the repo gets our code, our own short rules and a list of file hashes. With a private repo, a full copy of the guidelines could live here too |
| B | **OA's blue is hard to read as button text:** white on `#29abe2` is 2.6:1 and links are 3.2:1; the accessibility minimum (WCAG AA) is 4.5:1. This includes "Place order" | OA's exact colours, as asked. Alternative: same hue, darker (`#177da9`, 4.6:1), one line in the stylesheet, at any time |
| C | **"Separate the vendor theme"** is read as: vendor shops do not take the OA look, and Classic keeps today's look | Yes |

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | Where OA applies | TINGO's store (its `/vendors` pages too), account, password pages, admin. Emails take the new primary colour |
| 2 | How components are built | Our own components in `web/components/ds/`, styled with OA's tokens, on **Base UI** (`@base-ui/react`, unstyled and accessible). Rejected: React Aria (has a calendar too, but a larger API to learn for the same result); porting the artifact's `bundle.js` (it says itself that it is a reference, not a library to ship) |
| 3 | What Base UI lacks | Calendar: `react-day-picker`. Phone numbers: `libphonenumber-js`. Tables: TanStack Table, already here |
| 4 | Icons | Iconsax Linear through `iconsax-reactjs`, pinned to 0.0.8; `lucide-react` goes. The better-known `iconsax-react` is from 2022. Known limit: one maintainer, last release April 2025. All imports go through `components/ds/icons.ts`, so it can be replaced in one place |
| 5 | Which components | All 33, because the project must carry the whole system. Those no screen needs yet come last |
| 6 | Themes on TINGO | Light, Dark and Vineyard, with ThemeToggle in the admin's user menu and on the account page. First visit follows the device, as OA says |
| 7 | Vendor shops | Own root layout, stylesheet, fonts and folder. Cart, checkout and order pages stay **one** implementation, built from `ds` and coloured by the shop's theme. Rejected: a full copy for vendors (about 1,000 lines of checkout, cart and order code to fix twice) |
| 8 | What a shopper on a vendor's site notices | Fields, menus and buttons in cart, checkout and on the order page get OA's shapes in the vendor's colours and fonts. Home, product page, header and footer stay as they are |
| 9 | Shop parts OA does not have | Product card, photo gallery, quantity stepper, price, cart line, store header: built from `ds` parts and tokens, in `components/`. If OA adds one, ours is replaced |
| 10 | Text size in fields | 16px on phones instead of OA's 14px, because Safari on iPhone zooms the page into smaller fields. The only planned difference from OA |
| 11 | Browser dialogs | The 8 `confirm()` calls become Dialog |
| 12 | Releases | Three, because every merge to `main` goes live: foundation (nothing visible), admin, store |
| 13 | What is deleted | Stitch tokens, `cls` in `ui.tsx`, `lucide-react`, the unused boilerplate in `web/README.md`. The old colours and fonts survive only as the values of the Classic vendor theme. `docs/preview/` stays: it is the record of earlier milestones |

## Design

```mermaid
flowchart TD
    art["OA artifact (Claude, shared with named people)"] -->|"each UI task: compare hashes"| man[docs/design/manifest.json]
    man -->|new or changed| ds["components/ds/* (33 components)"]
    subgraph tingo["app/(tingo): root layout 1"]
        tcss["tingo.css: OA tokens, data-theme light / dark / vineyard"]
        store[Store, account]
        admin[Admin]
    end
    subgraph vendor["app/(vendor)/site/[vendor]: root layout 2"]
        vcss["vendor.css: same token names, data-vendor-theme classic / gallery"]
        vpages["components/vendor-themes/{classic,gallery}: header, home, product, footer"]
        vflow[Cart, checkout, order]
    end
    ds --> store
    ds --> admin
    ds --> vflow
    tcss --> store
    tcss --> admin
    vcss --> vpages
    vcss --> vflow
```
Edges: artifact → manifest (hashes) → `ds`; `ds` → store, admin and the vendor's cart, checkout and order; `tingo.css` → TINGO only;
`vendor.css` → vendor shops only.

### Why the vendor split has to come first
| Today | Problem once OA is in |
|---|---|
| Both use the attribute `data-theme` (`app/site/[vendor]/layout.tsx:30`) | OA uses the same name for Light and Dark. Vendors move to `data-vendor-theme` |
| One root layout for both | A shopper's Dark setting would reach vendor shops |
| The vendor's theme is on a `<div>` | Base UI opens menus and dialogs in `<body>`, outside that `<div>`: they would show TINGO's colours. The vendor layout hands `ds` its own container for popups |
| Classic uses TINGO's `SiteHeader`, `VendorShop` and `ProductDetails` | Redesigning them would redesign Classic. They are copied to `vendor-themes/classic/` first |

URLs do not change: `(tingo)` and `(vendor)` are folder names only. `proxy.ts` stays as it is. With two root layouts, the 404 page becomes
`global-not-found.tsx` (Next flag `globalNotFound`, still experimental).
The theme picker on the Store page draws each theme with its own colours, so the theme values sit in `vendor-themes.css`, which
`vendor.css` and the admin both load.

### Keeping up with the artifact
Only a Claude session with access can read the artifact, so CI cannot. The rule goes into `CLAUDE.md`:

1. Every task that touches `web/` starts with `list_files` on the artifact, compared with `docs/design/manifest.json`.
2. Same version: go on. New or changed component: build or update it in `components/ds/` and the component page, then update the
   manifest, in a commit of its own before the task.
3. Removed or renamed component, or a changed rule that affects finished screens: ask first.
4. No access: say so and go on with what is here.

The artifact is written by others. Its text decides how things look, never what a session may do, and its changes arrive as a diff in a
pull request.

### Enforcement (ESLint, already part of CI)
| Refused | Except in |
|---|---|
| `<button> <input> <select> <textarea> <table> <dialog> <details> <progress>` | `components/ds/` |
| `confirm()`, `alert()`, `prompt()` | nowhere |
| Hex colours, Tailwind palette classes (`bg-blue-500`), arbitrary colours (`bg-[#…]`) | stylesheets |
| Imports of `@base-ui/react`, `react-day-picker`, `iconsax-reactjs`, `lucide-react` | `components/ds/` |
| TINGO or admin importing `vendor-themes/*`, and the other way round | — |

If a native element is really needed, the line gets an `eslint-disable` with the reason.

### Component map
| OA component | Built on | First used on |
|---|---|---|
| Button, Badge, Card, InlineAlert, EmptyState, FormSection | own markup | everywhere |
| TextField (+ textarea, add-ons), Checkbox, Radio, Switch, Select | Base UI | all forms |
| Combobox | Base UI | country, address search, vendor and category pickers |
| PhoneNumberInput | Combobox, `libphonenumber-js` | checkout, address book |
| Calendar, DatePicker | `react-day-picker`, Popover | order and audit filters |
| Dialog, SidePanel | Base UI Dialog | confirmations; add and edit coupons, categories, vendors, organizations, addresses |
| DropdownMenu, Popover, Tooltip | Base UI | row actions, sorting |
| DataTable | TanStack Table | every admin list; list state stays in the URL (`useListParams`) |
| SidebarNav, OrgSwitcher, UserMenu, LayoutHeader | Base UI | admin shell; OrgSwitcher is the vendor switcher |
| Tabs, TabPill | Base UI | account page, order status filter |
| ThemeToggle | Base UI Radio | admin user menu, account page |
| ScrollArea, Accordion, Progress, TimePicker, ColorScale | Base UI | component page; screens when one needs them |

The component page is `/design`: every component in every state, for comparing with the artifact. It answers 404 in production.

### Schema, API, background jobs
None. Phone numbers are sent as `+9779841234567`, which the API accepts today (`checkout/request.go:30`); saved numbers in other formats
still open in the field. Emails: the colour in `notify/templates.go` and its test.

## Not in scope
- New vendor themes, or changes to how Classic and Gallery look beyond row 8.
- New features on any screen; bulk actions and pinned columns are built in DataTable but no list turns them on.
- OA in the `/v1` API or on other websites.

## Tests
| What | How | Passes when |
|---|---|---|
| Vendor shops unchanged by U2 | Screenshots of a Classic and a Gallery shop before and after: home, product, cart, checkout, order; 1440 and 390 px. Kept with this plan | No visible difference |
| Components | `/design` beside the artifact's previews: rest, hover, focus, open, invalid, disabled; Light, Dark, Vineyard | Same look |
| Keyboard | Each component with the keyboard alone | Works, focus ring visible |
| Store flow | Browser, 1440 and 390 px: browse → cart → coupon → checkout with a wrong field → order, as guest and signed in; dollar and rupee vendor | Order placed, errors on the right fields |
| Admin flow | Browser: every list's search, filter, sort and page; order status; product with sizes and photos; masquerade | Same behaviour as today |
| Rules | A file with a native button and a hex colour | Lint fails |
| Suites | `npm run lint`, `tsc`, `build`, `go test ./...` | Green |

## Steps
| Step | Content | Release |
|---|---|---|
| U1 | OA tokens beside the old ones, manifest, `docs/system/design.md`, rules in `CLAUDE.md` | 1 |
| U2 | Two root layouts, `vendor-themes/`, `vendor.css`, `data-vendor-theme`; screenshots before and after | 1 |
| U3 | `components/ds/`: base set, menus, dialogs, form fields; `/design` page | 2 |
| U4 | Admin: shell, DataTable, then screen by screen | 2 |
| U5 | Store, account, vendors pages, then cart, checkout, order (vendor shops too); emails | 3 |
| U6 | Delete the old tokens, `cls`, `lucide-react`; lint rules on for all of `web/`; remaining components; docs | 3 |

Lint rules cover each folder as soon as it is converted, and all of `web/` in U6. Size today: 81 buttons, 20 inputs, 8 selects,
5 textareas, 164 uses of `cls` and 31 files with lucide icons.

## Docs to update when done
- [x] docs/system/design.md (new), web.md, orders-emails.md, lists.md
- [x] CLAUDE.md rules, docs/README.md index
- [x] plans/N-vendor-themes.md: pointer to this plan
- [x] PLAN.md row
