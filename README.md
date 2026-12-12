# TINGO

Multi-vendor apparel marketplace with Cash on Delivery checkout, a page per vendor (`/vendors/[slug]`), and an admin where
organization members switch between their vendors and super admins can act as any vendor (audited).

| Part | Stack |
|---|---|
| `web/` | Next.js 16 (App Router, Cache Components) + Tailwind v4 |
| `backend/` | Go + Echo + sqlc + pgx + PostgreSQL 16, goose migrations |

Status and roadmap: [`docs/PLAN.md`](docs/PLAN.md).

## Run locally
Needs Docker, Go 1.26, Node 22 (and [sqlc](https://sqlc.dev) 1.31 to regenerate queries).
```bash
make infra && make migrate && make seed
```
```bash
make api
```
```bash
cd web && npm install && API_URL=http://localhost:8080 npm run dev
```
- Store: http://localhost:3000 · account: /account · admin: http://localhost:3000/admin
- Demo accounts, password `tingo-demo-pass` (demo data only): `admin@tingo.store` (super admin), `owner@knitlab.co` (org owner), `owner@yangla.store` (Yangla Clothing owner), `shopper@tingo.store` (customer). `tingo dev` also offers a password-less dev sign-in on `/admin/login`.
- Mailpit inbox: http://localhost:8025
- Demo coupons: `WELCOME10`, `WINTER20` (over $100), `FALL15` (expired)

## Backend commands (`cd backend && go run ./cmd/tingo <cmd>`)
| Command | What it does |
|---|---|
| `dev` | migrate + API + worker in one process, dev sign-in on |
| `api` | HTTP API only (dev sign-in off unless `DEV_LOGIN=true`) |
| `worker` | delivers outbox emails; hourly cleanup of idle guest carts, expired sessions and old password links |
| `migrate` / `seed` | apply migrations / reset the DB to demo data (`seed` refuses with `APP_ENV=production`) |
| `create-admin -email …` | make an account a super admin; prints a one-time link to set its password |
| `healthcheck` | exit 0 when the local API answers `/healthz` (container health check) |

Configuration: [`.env.example`](.env.example).

## Architecture
Diagrams of the system, the per-vendor order split and the data model: [`docs/architecture.html`](docs/architecture.html) (open it in a browser).

## Deploy
Docker images (built and pushed to GHCR by CI) + Caddy for HTTPS, managed Postgres, any SMTP provider:
[`docs/DEPLOY.md`](docs/DEPLOY.md), stack in [`deploy/`](deploy).

## Checks
`make check` runs what CI runs ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)):
- Backend: `sqlc diff`, `gofmt`, `go vet`, `go test ./... -race` against Postgres (`TEST_DATABASE_URL`)
- Web: `npm run lint`, `tsc --noEmit`, `npm run build`
