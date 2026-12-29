# TINGO docs — the source of truth

These docs describe how TINGO works **today**. If the code and a doc disagree, that is a bug: fix one of them in the
same PR. Every new feature starts here, not in the code.

| Doc | What it answers |
|---|---|
| [PLAN.md](PLAN.md) | What is done, what is next, decisions waiting on someone |
| [system/overview.md](system/overview.md) | The moving parts (web, API, worker, Postgres, SMTP) and the Go package map |
| [system/data-model.md](system/data-model.md) | Every table, how they connect (ER diagram), and the rules the database enforces |
| [system/api.md](system/api.md) | Every HTTP route: who may call it and what it does |
| [system/cart-checkout.md](system/cart-checkout.md) | Cart lifecycle, the calculator, the checkout transaction, error codes |
| [system/orders-emails.md](system/orders-emails.md) | Vendor order statuses, cancel/restock, the outbox and emails, background jobs |
| [system/access.md](system/access.md) | Sign-in, sessions, roles, vendor scoping, masquerade, audit |
| [system/addresses.md](system/addresses.md) | Structured addresses, autocomplete (Photon), the customer address book |
| [system/lists.md](system/lists.md) | The list contract: paging, sorting, filters, search |
| [system/web.md](system/web.md) | Page map, providers, how the web app talks to the API |
| [system/design.md](system/design.md) | The design system: rules, themes, components, how to pull in updates |
| [integration.md](integration.md) | For other developers: sell TINGO's products on their website (`/v1`) |
| [DEPLOY.md](DEPLOY.md) | Running it in production |
| [plans/](plans/) | One spec per feature, written **before** it is built |

## How a feature is built

```mermaid
flowchart LR
    A[Request] --> B[Read docs/system/*<br/>for the parts it touches]
    B --> C[Write docs/plans/X.md<br/>from _template.md:<br/>decisions, diagrams,<br/>schema, API, UI, tests]
    C --> D{Approved?}
    D -- questions --> C
    D -- yes --> E[Build + tests]
    E --> F[Update docs/system/*<br/>to match the code]
    F --> G[Plan status = Done<br/>PLAN.md row updated]
    G --> H[PR: code + docs together]
```

Rules:
1. **Docs first.** No code for a feature until its plan in `docs/plans/` is approved.
2. **Docs last.** A PR that changes behaviour, schema, routes or screens also updates the matching `docs/system/*.md`.
   Without that it is not done.
3. **Diagrams are Mermaid** inside Markdown, so GitHub renders them and they diff like code.
4. Each system doc ends with "Verified against" (the commit it was last checked against).
5. Plans keep their history (decisions, Q&A). System docs describe only the current state.
