# L — Deploy to Vercel

Status: **in progress** (L1–L3 done: live since 2026-12-28 with demo data. Order emails are sent since the app password was replaced that day. L4 added 2026-12-29: every merge to `main` is released by CI. Open: password-reset email (T6) not retested)
Touches: [overview](../system/overview.md), [DEPLOY.md](../DEPLOY.md), [PLAN.md](../PLAN.md)

**TL;DR** — One Vercel project runs all three parts on one origin: `web` (Next.js), `api` (Go container) and `worker`
(Go daemon). Expected change: one new `vercel.json`, a CI deploy job, docs; no Go or TypeScript code, unless check T4 fails.
Postgres and SMTP are external. The Compose setup in `deploy/` stays as it is and remains the fallback.
Checked against: commit `ca14b85`, Vercel docs and `openapi.vercel.sh/vercel.json` on 2026-12-28. Nothing is deployed yet.

## Goal
TINGO is live on a public https URL without a server to maintain, with the same behaviour as the Compose setup:
one origin for pages and `/api`, one worker, migrations applied before new code runs.

## Open questions
| # | Question | Recommended | Alternative |
|---|---|---|---|
| Q1 | Real store or demo? | **Real: Pro**, with the worker | Demo: Hobby, no worker. The shop and checkout work, but **no email is sent** (orders, invites, password resets) |
| Q2 | Postgres | **Answered: Neon through the Vercel Marketplace**, Free plan, `iad1` (it runs Postgres 18; CI tests on 16) | Any Postgres 16 with TLS that allows `citext` and `pg_trgm` |
| Q3 | SMTP provider | **Answered: Gmail** (`smtp.gmail.com:587`, `starttls`) with a personal Google account | A transactional provider with TINGO's own domain, once there is one |

Why the worker needs Pro: it runs all the time. Hobby stops daemons after 420 GB-hours a month, which one 1 GiB worker
uses in 17.5 days (420 / 24). Emails would then stop until the 1st.

Cost at Vercel's "starting at" prices: Pro $20/month + worker memory about $15.50/month (1 GiB × 730 h × $0.0212), plus
worker CPU, web/API usage and the database. The worker polls every second (`notify/worker.go`, `pollInterval`), so a
database that bills by active time never goes to sleep. Neon Free allows 100 CU-hours a month and suspends the database when
they run out: at the smallest size (0.25 CU) that is about 16.7 days, and then **the whole store is down**, not only email.

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | Layout | One project with Vercel **Services** (`web`, `api`) and a **Daemon** (`worker`). Same origin, so the `SameSite=Lax` cookie and the Origin check work unchanged. |
| 2 | API runtime | Container from the existing `backend/Dockerfile`. The Go runtime is ruled out: it only detects `main.go`, `cmd/api` or `cmd/server`, and passing the `api` argument is not documented. |
| 3 | `/api` prefix | Vercel keeps it, Caddy strips it. A rewrite inside the `api` service strips it, so the Go routes do not change. (A `request.path` transform was tried first: the catch-all route Vercel adds for containers puts the original path back.) |
| 4 | Pages → API | Service binding fills `API_URL` at runtime (`web/lib/api.ts` already reads it). Fallback: `API_URL=https://<domain>/api`. |
| 5 | Port | Project setting `PORT=8080`, matching the image's `HTTP_ADDR=:8080`. |
| 6 | Database URL | The **direct** connection string, not the pooled one: `database.Connect` sends `plan_cache_mode` as a startup parameter, which PgBouncer-style poolers can reject. Neon's variables carry the prefix `NEON_` so its pooled URL does not become `DATABASE_URL`; `DATABASE_URL` is a copy of `NEON_DATABASE_URL_UNPOOLED`, so update it if the password is rotated. |
| 7 | Migrations | Vercel documents no pre-deploy hook. CI builds `tingo` from the same commit, runs `tingo migrate`, then deploys. A failed migration stops the deploy. (Not the published image: it runs as `APP_ENV=production` and refuses to start without every other setting.) |
| 8 | Deploy trigger | CI only (`git.deploymentEnabled: false`). A Git-triggered deploy would race the migration, and previews would need their own database. |
| 9 | Data | Starts empty; first admin through `create-admin`. **Never seed it**: the demo super admin's password is in this public repo. |
| 10 | UPS | Off until a super admin saves credentials (plan Q); needs `SETTINGS_KEY`. |
| 11 | Gmail | Signs in with an **app password** (needs 2-Step Verification), not the account password. `MAIL_FROM` uses the same account as `SMTP_USERNAME`. Google's limit is 500 messages a day on a personal account (2,000 on paid Workspace). The account address stays out of this public repo. |

## Design

```mermaid
flowchart LR
    browser([Browser]) --> edge[Vercel routing<br/>HTTPS, headers]
    subgraph project[One Vercel project]
        edge -- "/api/* (prefix stripped)" --> api[api<br/>container: tingo api]
        edge -- "everything else" --> web[web<br/>Next.js]
        web -- "binding: API_URL" --> api
        worker[worker<br/>daemon: tingo worker]
    end
    api --> pg[(Postgres, external)]
    worker --> pg
    worker -- SMTP --> smtp[(Mail provider)]
```

Edges: browser → Vercel routing; routing → api (`/api/*`); routing → web (the rest); web → api (binding);
api → Postgres; worker → Postgres; worker → SMTP.

```mermaid
sequenceDiagram
    participant M as merge to main
    participant CI as GitHub Actions
    participant DB as Postgres
    participant V as Vercel
    M->>CI: tests, build and push images
    CI->>DB: tingo migrate (built from this commit)
    Note over CI,DB: fails → stop, the old version keeps running
    CI->>V: vercel deploy --prod
    V->>V: build web, api, worker; switch traffic
    CI->>V: GET /api/healthz
```

### `vercel.json` (repo root)
`installCommand` is set because a stray `web/bun.lock` next to `package-lock.json` could make Vercel pick Bun.
The headers match `deploy/Caddyfile`.

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "git": { "deploymentEnabled": false },
  "regions": ["iad1"],
  "services": {
    "web": {
      "root": "web/",
      "framework": "nextjs",
      "installCommand": "npm ci",
      "bindings": [{ "type": "service", "service": "api", "format": "url", "env": "API_URL" }]
    },
    "api": {
      "root": "backend/",
      "runtime": "container",
      "entrypoint": "Dockerfile",
      "rewrites": [{ "source": "/api/:path(.*)?", "destination": "/:path" }]
    }
  },
  "daemons": {
    "worker": {
      "root": "backend/",
      "entrypoint": "Dockerfile",
      "command": ["/tingo", "worker"],
      "instances": { "iad1": 1 },
      "resources": { "requests": { "memory": "1Gi" } }
    }
  },
  "rewrites": [
    { "source": "/api/(.*)", "destination": { "service": "api" } },
    { "source": "/(.*)", "destination": { "service": "web" } }
  ],
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "Strict-Transport-Security", "value": "max-age=31536000; includeSubDomains" },
        { "key": "X-Content-Type-Options", "value": "nosniff" },
        { "key": "X-Frame-Options", "value": "DENY" },
        { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" },
        { "key": "Permissions-Policy", "value": "camera=(), microphone=(), geolocation=(), payment=()" }
      ]
    }
  ]
}
```

For a demo (Q1 = Hobby): leave out `daemons` and set `SMTP_TLS=none` with no credentials. Unsent emails collect in
`outbox`, so clear them before turning the worker on, or it sends them all at once.

### Settings
| Where | Name | Value |
|---|---|---|
| Vercel (production) | `PORT` | `8080` |
| | `STORE_URL`, `CORS_ORIGIN` | `https://tingo-ecommerce.vercel.app` until there is a domain |
| | `DATABASE_URL` | direct (unpooled) URL, stored as a secret |
| | `SMTP_HOST`, `SMTP_PORT`, `SMTP_TLS` | `smtp.gmail.com`, `587`, `starttls` |
| | `SMTP_USERNAME`, `MAIL_FROM` | the Google account; `TINGO <same account>` |
| | `SMTP_PASSWORD` | the app password, stored as a secret |
| GitHub Actions secrets | `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | ids only. Sign-in is a Vercel OIDC policy instead of a token, and the database URL is read from Vercel |

`APP_ENV=production` is already set in the image, so `config.Validate` still refuses unsafe settings.

### Schema, API, screens
No changes.

## Risks
| Risk | Effect | Handling |
|---|---|---|
| Services, containers and daemons are all **beta** | Behaviour or prices can change | `deploy/` stays working; only `DATABASE_URL` and DNS would move |
| Visitor IP behind Vercel's proxy | If the API saw Vercel's IP, all visitors would share one rate limit | **Checked live (T4):** the API sees the real visitor IP and ignores forged headers; no code change |
| Rate limits are in memory, per instance | With N instances the limit is up to N times higher, and it resets when an instance stops | Accepted: the account lockout is in Postgres (`users.locked_until`) and still holds |
| Outbound SMTP ports are not documented | Emails may not leave the daemon | **Checked live:** port 587 is open; Gmail answers |
| Idle API containers shut down after 5 minutes | The first visit after a quiet period is slower | Measure in T1 |

## Not in scope
Preview deployments, vendor subdomains (D phase 2), image uploads (D phase 3), public API cache (H), UPS labels.

## Tests
No new unit tests unless T4 fails. After the first deploy, on the live URL:

| # | Check | Passes when |
|---|---|---|
| T1 | `GET /api/healthz`, warm and after 10 idle minutes | `{"status":"ok"}` both times; both timings written down |
| T2 | `GET /api/store/products?vendor=<slug>` | Only that vendor's products (prefix stripped, query string kept) |
| T3 | Open the home page and a product page | Products show in the server-rendered HTML (binding works) |
| T4 | Which IP the API uses, with plain requests and with forged `X-Forwarded-For` / `X-Vercel-Forwarded-For` | Always the real visitor IP. (Testing with two networks is not enough: each API instance has its own limits) |
| T5 | Sign in, add to cart, check out; desktop and phone | Order created; cookie is `Secure`; response headers match the Caddyfile |
| T6 | Order and password-reset emails | Both arrive; logs show one worker |
| T7 | `POST` with `Origin: https://example.com` | 403 `bad_origin` |

## Steps
1. **L1 — Accounts (you):** answer Q1–Q3, `npx vercel login`, create the database and the SMTP account.
2. **L2 — Config:** add `vercel.json`, link the project, set the variables.
3. **L3 — First deploy by hand:** migrate, `vercel deploy --prod`, `create-admin`, run T1–T7.
4. **L4 — CI:** a `deploy` job after `images` on `main`: migrate, deploy, check `/api/healthz`.
5. **L5 — Docs:** the list below.

Rollback: promote the previous deployment in Vercel. Migrations are additive by convention, so the old code still runs.

## Docs to update when done
- [ ] `docs/DEPLOY.md`: a Vercel section next to the Docker one
- [ ] `docs/system/overview.md`: containers diagram and "Verified against"
- [ ] `docs/PLAN.md`: the "Go live" decision and a row for J
