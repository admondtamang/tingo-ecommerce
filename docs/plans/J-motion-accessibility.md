# J — Motion and accessibility

Status: **draft**
Touches: [web.md](../system/web.md)

## Goal
Small, quick animations that show what changed (item added, message appeared, page loaded), and a store and admin that
work with a keyboard, a screen reader, low vision and "reduce motion". Target: WCAG 2.2 AA.

## What was found
All 26 screens were checked on `main` @ ca14b85 with axe-core, on desktop and phone, plus a manual read of the code.

| # | Problem | Where | WCAG |
|---|---|---|---|
| 1 | "Reduce motion" is ignored; 29 skeletons pulse forever | everywhere | 2.3.3 |
| 2 | Links with only an icon on phones have no name | cart, checkout, new product: "back" links | 2.4.4, 4.1.2 |
| 3 | Low contrast: input borders 1.7:1, input focus ring 1.4:1 (its border does turn blue), placeholders 3.2:1, "Only 2 left" 3.2:1 | shared styles in `ui.tsx`, product page | 1.4.3, 1.4.11 |
| 4 | "Choose a size first" is not announced, and focus stays on the button | product page | 4.1.3, 3.3.1 |
| 5 | A blocked "Proceed to checkout" still opens with the keyboard | cart | 4.1.2 |
| 6 | Every "Remove" button reads the same; focus is lost after removing | cart | 2.4.6, 2.4.3 |
| 7 | No "skip to content" link | store and admin | 2.4.1 |
| 8 | Wide table cannot be scrolled with the keyboard | audit log on a phone | 2.1.1 |
| 9 | Spoken name does not match the visible text ("Cart 0") | header cart button | 2.5.3 |
| 10 | Smaller: checkout has no `h1`, a label on a plain `div`, two unnamed side panels | checkout, store page, new product | 1.3.1, 4.1.2 |

Two bugs found on the way, fixed in J1 too:
- **Cart dead end after a UPS fallback.** When the cart switches the shopper from UPS to cash on delivery, that notice
  (`shipping_method_changed`) greys out "Proceed to checkout" (`cart-view.tsx`). It is only information.
- **Wrong promise on every product page:** "Free shipping & Cash on Delivery available at checkout" is no longer true
  since plan I (vendors charge a COD fee, and some do not take COD).

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | Library | None. CSS and Tailwind only |
| 2 | What moves | Colour changes on links and buttons, a slight press on buttons, new messages and cart lines fade in, the header count pops when it changes, address suggestions fade in, page content fades in |
| 3 | What does not | No parallax, no autoplay, no scroll effects, nothing that delays a click. Leaving elements just disappear |
| 4 | Speed | 120 ms for colour, 200 ms for entering, `--ease-standard` |
| 5 | Reduced motion | One global rule turns every animation and transition off, current and future |
| 6 | Colours | Input borders and placeholders get darker, and the low-stock orange becomes `#b45309` (5.0:1). **This is a visible change to the design** |
| 7 | Confirm dialogs | Stay the browser's own: already accessible |

## Design

```mermaid
flowchart LR
    A[Something changes] --> B{Reduce motion on?}
    B -- yes --> C[Shown at once]
    B -- no --> D[120 to 200 ms, opacity and transform only]
    A --> E[Announced: role=status or alert]
```

No schema, API or email changes.

### Web
- `globals.css`: `fade-in` and `pop` keyframes, the reduced-motion rule, shared link/button transition.
- `ui.tsx`: contrast and focus ring in `cls`, `Notice` fades in, skip link.
- `product-purchase.tsx`, `cart-view.tsx`, `cart-button.tsx`, `checkout-view.tsx`, `address-fields.tsx`,
  `admin-shell.tsx`, `data-table.tsx`, `store-page-view.tsx`, `product-form-view.tsx`: the fixes above.

## Not in scope
Page-to-page view transitions, dark mode, a formal audit with screen-reader users.

## Tests
- axe-core on all 26 screens, desktop and phone, with a full cart: no violations.
- Playwright: with reduced motion on, no element animates; the skip link works; add to cart and checkout by keyboard only.
- axe finds only part of the problems, so passing it is not proof of full compliance.

## Steps
J1 accessibility fixes → J2 motion → J3 docs

## Docs to update when done
- [ ] docs/system/web.md
- [ ] PLAN.md row
