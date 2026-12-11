# TINGO

Multi-vendor apparel store with Cash on Delivery checkout, plus a minimal org-scoped admin.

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
- Store: http://localhost:3000 · admin: http://localhost:3000/admin (password-less test sign-in, dev only)
- Mailpit inbox: http://localhost:8025
- Demo coupons: `WELCOME10`, `WINTER20` (over $100), `FALL15` (expired)

## Backend commands (`cd backend && go run ./cmd/tingo <cmd>`)
| Command | What it does |
|---|---|
| `dev` | migrate + API + worker in one process, dev sign-in on |
| `api` | HTTP API only; needs `SESSION_SECRET` (≥ 32 chars) unless `DEV_LOGIN=true` |
| `worker` | delivers outbox emails; deletes guest carts idle for 30 days |
| `migrate` / `seed` | apply migrations / reset the DB to demo data |

Configuration: [`.env.example`](.env.example).

## Checks
`make check` runs what CI runs ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)):
- Backend: `sqlc diff`, `gofmt`, `go vet`, `go test ./... -race` against Postgres (`TEST_DATABASE_URL`)
- Web: `npm run lint`, `tsc --noEmit`, `npm run build`
