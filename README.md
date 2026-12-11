# TINGO

Multi-vendor apparel store with Cash on Delivery checkout.

| Part | Stack |
|---|---|
| `web/` | Next.js 16 (App Router) + Tailwind v4 |
| `backend/` | Go + Echo + sqlc + PostgreSQL 16 |

## Status
See [`docs/PLAN.md`](docs/PLAN.md). Step 1 (storefront UI on mock data) is done;
screenshots are in [`docs/preview/step1`](docs/preview/step1).

## Run the storefront (mock data)
```bash
cd web && npm install && npm run dev
```
Open http://localhost:3000 — try promo codes `WELCOME10`, `WINTER20`, `FALL15`.
