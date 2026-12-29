# Deploying TINGO

Two ways to run it: **one Docker host** (below) or [**Vercel**](#on-vercel). Both keep pages and `/api` on one origin.

One Docker host runs Caddy (HTTPS), the Next.js server, the Go API and the worker.
Postgres is a managed service. Email goes through any SMTP provider.
The images are built by CI and pulled from GHCR. Everything is in [`deploy/`](../deploy).

```
browser ──https──▶ Caddy ──/api/*──▶ api (Go, :8080) ──▶ Postgres (managed)
                     └────other───▶ web (Next.js, :3000) ──server-side──▶ api
                                     worker (Go) ──▶ Postgres, SMTP provider
```

Pages and API share one origin. Two things depend on that: the session cookie
(`SameSite=Lax`, `Secure`) and the API's Origin check.

## What you need
- A Linux host with Docker Engine and the Compose plugin; ports 80 and 443 open.
- A DNS `A`/`AAAA` record for your domain pointing at the host. Caddy gets the certificate on first start.
- Managed Postgres 16 (any provider), reachable from the host, with TLS and daily backups / point-in-time recovery.
- An SMTP provider with your sending domain verified (SPF + DKIM). Port 587 with STARTTLS, or 465 with TLS.
- Read access to the GHCR images (`ghcr.io/admondtamang/tingo-api`, `tingo-web`).
  They are pushed by CI on every merge to `main`. If they are private, run `docker login ghcr.io` on the host
  with a token that has `read:packages`, or make the packages public in GitHub.

## First deploy
```bash
git clone https://github.com/admondtamang/tingo-ecommerce.git && cd tingo-ecommerce/deploy
cp .env.example .env && chmod 600 .env   # then fill in every value
docker compose pull
docker compose up -d                      # migrate runs first, then api + worker + web + caddy
docker compose ps                         # all healthy; migrate "exited (0)"
```

The API checks the settings at startup and refuses to run with anything unsafe. It names every problem:
`DEV_LOGIN=true`, a non-https `STORE_URL`/`CORS_ORIGIN`, unset `SMTP_TLS`, SMTP credentials without TLS.

### Create the first admin
A production database has no demo data. Make your account the super admin:
```bash
docker compose run --rm api create-admin -email you@example.com -name "Your Name"
```
This prints a link that sets the password. It works once and expires in 7 days. Open it, choose a password, and
you land in `/admin`. Then go to **Platform → Organizations / Vendors** to create the first org and vendor, and invite
its owner from **Members** (they get an invite email).

Running it for an account that already has a password only grants super admin; the password stays.

## Updating
CI pushes images tagged with the full commit SHA (and `latest`). Pin a SHA in `.env` to deploy exactly that build:
```bash
sed -i 's/^TINGO_TAG=.*/TINGO_TAG=<commit sha>/' .env
docker compose pull && docker compose up -d
```
Migrations run automatically before the new API starts. Migrations are additive by convention. To roll back, set the
previous SHA and `up -d` again; a migration that removes something needs its own plan.

### Dropping or renaming a column
Migrations run before the new version starts, so the version that is live always meets the new schema, and meets it again after a
rollback. sqlc names every column in its queries, also for `SELECT *`. A column therefore goes in two releases:

1. **Stop naming it.** Add the new column if it is a rename, plus a trigger that keeps both in step. List the old one in
   `backend/db/pending_drops.sql`: only sqlc reads that file, so the generated code no longer names a column that still exists.
2. **Drop it**, after the first release has been live for a day. Delete its line from `pending_drops.sql`; the generated code must not change.

Before each release, run the test suite of the version that is live with the new migration added. Example: [plan T](plans/T-vendor-carrier.md).

## Operating
| Task | Command |
|---|---|
| Logs (JSON) | `docker compose logs -f api worker` |
| Health | `curl https://<domain>/api/healthz` → `{"status":"ok"}` (checks the database) |
| Restart one service | `docker compose restart api` |
| Grant another super admin | `docker compose run --rm api create-admin -email …` |

- **Run exactly one worker.** It sends emails (claimed with `FOR UPDATE SKIP LOCKED`, so a second one would be safe,
  only wasteful) and does the hourly cleanup.
- The API is stateless (sessions live in Postgres), so you can run more API replicas behind Caddy.
- Size the connection pool with `pool_max_conns` in `DATABASE_URL`. The default is the larger of 4 and the CPU count.
- Emails that keep failing for about 24 hours (56 tries) are marked dead in the `outbox` table. Check it if an email goes missing.

## Settings
See [`deploy/.env.example`](../deploy/.env.example). In short:

| Variable | Notes |
|---|---|
| `APP_ENV=production` | Turns on the startup checks and JSON logs; refuses `seed` and `dev`. Set by the image. |
| `STORE_URL`, `CORS_ORIGIN` | `https://` origin of the site. Used in email links and the Origin check. `CORS_ORIGIN` is only for pages on another hostname than the API they call; comma-separated. |
| `DATABASE_URL` | `sslmode=require` (or `verify-full`) for a managed database. |
| `SMTP_TLS` | `starttls` (587), `tls` (465), or `none` for a relay on a private network (no credentials allowed). |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | Both or neither; only sent over TLS. |
| `DEV_LOGIN` | Must be `false`. The API refuses to start otherwise. |
| `SETTINGS_KEY` | 32 random bytes in base64 (`openssl rand -base64 32`). Encrypts the UPS credentials a super admin enters in Admin → Shipping. Without it the shop runs, but they can't be saved. If it is lost or changed, UPS is off until they are entered again. `UPS_BASE_URL` points at a fake UPS for local tests only; refused in production. |
| `GEOCODER_URL` | Photon instance for address autocomplete. The public `photon.komoot.io` is fair-use only; for real traffic self-host [Photon](https://github.com/komoot/photon) (a Docker container plus a multi-GB OpenStreetMap index) and point this at it. `off` = manual entry only. |

Keep `deploy/.env` out of git (it is ignored) and readable only by the deploy user.

## Without a managed database
For staging or a very small install, the stack can run Postgres itself:
```bash
# in .env: POSTGRES_PASSWORD=<long random>, and
# DATABASE_URL=postgres://tingo:<same password>@postgres:5432/tingo?sslmode=disable
docker compose --profile db up -d
```
You then own the backups, for example a nightly `docker compose exec postgres pg_dump -U tingo tingo | gzip > …`
copied off the host.

## On Vercel
Live at `https://tingo.yangla.store` (project `tingo-ecommerce`). Design and checks: [plan L](plans/L-vercel.md).
Config is [`vercel.json`](../vercel.json): `web` and `api` are Services, the worker is a Daemon (all in beta).

| Item | Value |
|---|---|
| Database | Neon (`tingo-db`, `iad1`). `DATABASE_URL` is a copy of `NEON_DATABASE_URL_UNPOOLED`; update it if the password is rotated |
| Extra settings | `PORT=8080` |
| Visitor IP (rate limits) | Works as is: the API's direct peer is private and Vercel sets `X-Forwarded-For` to the one real IP, replacing forged values |
| `GEOCODER_URL` | `off`: the public Photon server refuses connections from Vercel. Point it at your own Photon to turn address search on |
| Product images | Files in `web/public/products` and `web/public/vendors`, resized by Vercel's image optimizer. With services, Vercel reads only the top-level `images` block in `vercel.json`, not `next.config.ts`: without it every photo is a 404. A new folder of images needs its own line there. Uploads go to a private `tingo` bucket in Neon Object Storage: `S3_ENDPOINT` (no `https://`), `S3_ACCESS_KEY` and `S3_SECRET_KEY` are copies of the `NEON_AWS_*` values, plus `S3_BUCKET=tingo`, `S3_REGION=us-east-1`, `S3_USE_SSL=true`, `S3_PUBLIC_URL=/api/store/images`. If Neon's keys are rotated, copy them again. Vercel refuses requests over about 4.4 MB, so the admin sends one photo per request, at most 4 MB |
| Email | Gmail with an app password; `MAIL_FROM` is the same account as `SMTP_USERNAME` |

**Releases are automatic:** every merge to `main` goes live. After the tests and images pass, the `release` job in
[`ci.yml`](../.github/workflows/ci.yml) runs the migrations, deploys and checks `/api/healthz`. If a migration fails, nothing is
deployed. Releases wait for each other; if several merges pile up, the newest one is released.

| Part | Value |
|---|---|
| Sign-in | No stored token. A Vercel OIDC policy (`npx vercel oidc-policies list`) trusts only this repo's `main` branch, and allows only `deploy` and `env pull (production)` on this project |
| Database | The job reads `NEON_DATABASE_URL_UNPOOLED` from Vercel, so there is no copy in GitHub |
| GitHub secrets | `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` (ids, not passwords) |
| Undo | `npx vercel rollback` (one version back on the Hobby plan). Migrations stay applied, so they must keep the old code working. **After a rollback new releases do not reach the domains** until you run `npx vercel promote <deployment>` |

By hand, only if CI is down: migrations first, then deploy from a clean checkout:
```bash
cd backend && DATABASE_URL='<direct url>' go run ./cmd/tingo migrate && cd ..
npx vercel deploy --prod
```
Changed settings only apply after a new deploy. Logs: `npx vercel logs --since 10m`. Worker: `npx vercel daemons ls`.

Quirk: for a few seconds after a deploy reports "ready", the old version can still answer. Wait before testing.

### Domains
| Hostname | Shows |
|---|---|
| `tingo.yangla.store` | TINGO (`STORE_URL`) |
| `<vendor slug>.yangla.store` | That vendor's shop ([plan M](plans/M-vendor-sites.md)). Nothing to set up per vendor |
| `yangla.store` | Yangla Clothing's shop (`OTHER_HOSTS` in `web/lib/vendor-sites.ts`). `yangla-clothing.yangla.store` still works too, with its own cart |
| `www.yangla.store` | Redirects to `yangla.store` (set on the Vercel project's domains) |
| `tingo-ecommerce.vercel.app`, `yanglashop.vercel.app` | The earlier addresses of TINGO and Yangla Clothing; still work |

Registrar: Spaceship. DNS: Cloudflare. The CNAMEs must be **DNS only** (grey cloud), so visitors and certificate checks reach Vercel:

| Type | Name | Value | For |
|---|---|---|---|
| CNAME | `*` | `969b8a676efd59c1.vercel-dns-017.com` | `tingo`, `www` and every vendor |
| CNAME | `@` | `969b8a676efd59c1.vercel-dns-017.com` | The bare domain |
| NS | `_acme-challenge` | `ns1.vercel-dns.com` | Lets Vercel issue and renew the `*` certificate; keep it |
| NS | `_acme-challenge` | `ns2.vercel-dns.com` | Same |

A record for one name (for example `shop`) hides the `*` record for that name. Check with `npx vercel domains verify tingo.yangla.store`.

For a shop on a domain that is not under `yangla.store`: add it to `OTHER_HOSTS` in `web/lib/vendor-sites.ts`, deploy, then
`npx vercel domains add <hostname> tingo-ecommerce`.
Caddy (`deploy/`) serves one hostname only, so vendor sites are Vercel-only for now.

**Demo data:** never run `tingo seed` against it. The seed has a public super-admin password and addresses on domains that are
not ours. The live demo data came from a copy with no passwords and with every address changed to the owner's inbox.

## Security notes
- Caddy sets HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy` and a `Permissions-Policy`, and limits API
  request bodies to 2 MB.
- Caddy replaces any client-sent `X-Forwarded-For`, so the per-IP login rate limit can't be bypassed by faking it.
- Containers run as non-root with read-only filesystems and `no-new-privileges`. The API image is distroless and
  has no shell.
- The password-less dev sign-in does not exist in production: the API refuses to start with `DEV_LOGIN=true`.

## Search indexes (migration 00006)

Migration 00006 enables `pg_trgm` (the database user needs the right to create extensions, or create it once as a superuser)
and builds trigram and list indexes. Goose runs it in a transaction, so the tables are locked while the indexes build:
seconds at today's size. On a large database, create those indexes by hand first with `CREATE INDEX CONCURRENTLY ... IF NOT
EXISTS` using the same names; the migration then skips them (all but `vendor_orders_vendor_idx`, which it rebuilds with new columns).
