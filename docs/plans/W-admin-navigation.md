# W — Submenus in the admin sidebar

Status: **built**, approved 2026-12-29 (branch `w-admin-navigation`)
Touches: [design](../system/design.md), [web](../system/web.md)

**TL;DR** — The super admin's sidebar goes from 10 links in one flat list to 5 rows: All orders, Catalog, Coupons, Accounts, Settings.
Three of them open a submenu, built the way the design system describes. Web only: no API, no migration, no address or page name changes.
Vendors' own sidebar (4 links) stays as it is. One pull request.
Checked against: `main` @ `ae5b6eb`; design artifact `1798545880-d01c` (unchanged), 2026-12-29.

## Goal
A super admin finds a page by what it is about, instead of reading ten equal rows.

## The menu
| Row | Kind | Pages in it | Address under `/admin/platform` |
|---|---|---|---|
| All orders | Link | | `/orders` |
| Catalog | Submenu | All products, Categories | `/products`, `/categories` |
| Coupons | Link | | `/coupons` |
| Accounts | Submenu | Organizations, Vendors, Members | `/orgs`, `/vendors`, `/users` |
| Settings | Submenu | Shipping, Developer settings, Audit log | `/shipping`, `/developers`, `/audit` |

```
 Open sidebar, on Vendors     Collapsed, pointing at Accounts
┌──────────────────────┐     ┌────┬──────────────────┐
│ TINGO Admin          │     │ T  │ Accounts         │
│                      │     │    │                  │
│ ▤ All orders         │     │ ▤  │  Organizations   │
│ ▣ Catalog          ⌄ │     │ ▣  │ ▌Vendors         │
│ ◈ Coupons            │     │ ◈  │  Members         │
│ ☺ Accounts         ⌃ │     │▌☺  │                  │
│  │ Organizations     │     │ ⚙  │                  │
│  │▌Vendors           │     │    │                  │
│  │ Members           │     │    │                  │
│ ⚙ Settings         ⌄ │     │    │                  │
└──────────────────────┘     └────┴──────────────────┘
 ▌ = the current page
```

## Approaches
| | Idea | Trade-off | |
|---|---|---|---|
| A | Submenus in the sidebar | Short list; a page in a closed group is one click further away | **Picked 2026-12-29** |
| B | Headings between the ten links | Every page one click away; the list gets longer, and it is not a submenu | |
| C | Five links, and tabs on each page | Pages hidden until their section is open; 8 pages change | |

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | All orders | A direct link: it is where the admin opens |
| 2 | Coupons | On its own: neither catalog nor a setting |
| 3 | "Accounts", not "Vendors" | Members lists every account, customers too (`users.sql`, `ListPlatformUsers`) |
| 4 | Pressing a group | Opens or closes it, and never leaves the page. Several can be open |
| 5 | What is open | The current page's group opens by itself, also when a link elsewhere leads into it. It then stays open until closed by hand. A reload starts again with only the current group open |
| 6 | Where you are | The page has the fill and the ribbon, and its open group only a coloured label. A closed group takes the fill and ribbon itself |
| 7 | Collapsed sidebar | Pointing at or pressing a group's icon opens a panel beside it with the group's name and pages. One at a time. It closes on choosing a page, on Escape, and when the pointer or focus leaves |
| 8 | Phones | The same submenus inside the menu that slides in. Opening a group does not close the menu |
| 9 | The "Platform" heading | Removed. It never has a second section to tell apart: a super admin sees the platform's menu, or while acting only the vendor's (`backend/internal/admin/handler.go`, `buildMe`) |
| 10 | Bug: an organization's members | `/admin/platform/v/:vendor/members` selects nothing in the sidebar today. It will select Organizations, and the page's header will read "Organizations / Members" |

## Design
```mermaid
stateDiagram-v2
    [*] --> Open: the page is in this group
    [*] --> Closed: it is not
    Closed --> Open: pressed, or the page moves into it
    Open --> Closed: pressed
```

Same as text: start → open (page is in the group) · start → closed (it is not) · closed → open (pressed, or the page moves into it) ·
open → closed (pressed).

### Web
| File | Change |
|---|---|
| `web/components/ds/sidebar-nav.tsx` | An item is a link, or a group: `{ label, icon, items: { href, label }[] }`. Open sidebar and phones: Base UI `Collapsible`. Collapsed: one Base UI `Popover` shared by all groups, so moving between icons swaps its content in place |
| `web/components/admin/admin-shell.tsx` | `platformNav` in the new shape. The logo's link names its page, because the first row could now be a group |
| `web/lib/admin-nav.ts` + test | Which row a page belongs to. Moves the rule now inside `AdminShell`, and adds decision 10 |
| `web/components/admin/members-view.tsx` | Breadcrumb to Organizations when opened from the platform |
| `web/components/ds/icons.ts` | `Setting2`, for Settings. Catalog uses `Box`, Accounts `People` |
| `web/app/(tingo)/design/shell.tsx` | The demo gets a group |

No new dependency: both Base UI parts are in the installed 1.10.0.

### Schema, API, background jobs
None.

## Not in scope
- The vendor's sidebar, renamed pages, new pages.
- Remembering open groups after a reload.
- Counts beside a row, such as pending orders.
- Search in the menu.

## Tests
| What | How | Passes when |
|---|---|---|
| Every platform page has its row | Unit test of `lib/admin-nav.ts`, with the detail pages | Each address gives the expected row; an organization's members give Organizations |
| Groups | Browser, 1440 px: Catalog → Accounts → Catalog, close the current group, reload on each of the 10 pages | Decisions 4 to 6 hold; exactly one row is marked each time |
| Collapsed | Browser: point from icon to icon, press, Escape, leave, choose a page; collapse and expand again | One panel at most; open groups come back |
| Keyboard only | Browser: Tab, Enter, Escape, open and collapsed | Every page reachable; focus returns to the icon after Escape |
| Phone | Browser, 390 px | Opening a group keeps the menu open, choosing a page closes it; no sideways scrolling |
| Looks | Browser: Light, Dark, Vineyard; reduced motion; a 600 px high window | Readable; no motion; the list scrolls |
| Others unchanged | Browser: vendor owner, and a super admin acting as a vendor | The same 4 links as before |
| The usual | `npm run lint`, `npm test`, `npx tsc --noEmit`, `npm run build` | Pass |

## Steps
| Step | Content |
|---|---|
| W1 ✓ | Submenus in `SidebarNav` and `SidebarPanel`, shown on `/design` |
| W2 ✓ | The five rows in the admin; the organization's members bug |
| W3 ✓ | Browser checks, then the docs below |

## Docs to update when done
- [x] docs/system/design.md: SidebarNav row, "Verified against"
- [x] docs/system/web.md: `admin-shell.tsx` row, "Verified against"
- [x] PLAN.md row
