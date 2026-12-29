# Access: sign-in, roles, scoping, audit

## Sign-in and sessions
- Email + password (`backend/internal/auth`), argon2id. Unknown emails take the same time as known ones.
- Session = random token in the HttpOnly cookie `tingo_session`; only its SHA-256 is in `sessions`. 30 days, sliding;
  `Secure` when `STORE_URL` is https; `SameSite=Lax`; new session on every sign-in.
- Unsafe requests from another Origin → 403 (`server.sameOrigin`). Allowed: the hostname being called, `STORE_URL`, `CORS_ORIGIN`.
  `/v1` is outside this rule: it never reads the session cookie, and checks the website's key and address instead (below).
- Lockout: 5 failures → 15 min. Per-IP rate limit on register, login, reset, password change (429).
- Reset links: 1 h, single use; a reset ends every session. Change password ends the user's other sessions.
- Dev sign-in (`/admin/dev-login`) exists only with `DEV_LOGIN=true`; production refuses to start with it.

## Who sees what

```mermaid
flowchart TD
    R[Request to /admin/...] --> U{Signed in?}
    U -- no --> E401[401]
    U -- yes --> A{Super admin or<br/>member of any org?}
    A -- no --> E403[403/404]
    A -- yes --> P{Path}
    P -- /platform/* --> SA{Super admin<br/>and not acting?}
    SA -- no --> E404[404 / 403 while acting]
    SA -- yes --> OKP[platform handler]
    P -- /vendors/:vendor/* --> V{requireVendor:<br/>member of vendor's org<br/>or super admin}
    V -- no --> E404b[404]
    V -- yes --> O{Members write?}
    O -- yes --> OW{role = owner}
    OW -- no --> E403b[403]
    OW -- yes --> OK[handler, queries filtered by vendor_id]
    O -- no --> OK
```

| Who | Can |
|---|---|
| Customer | Store, own account and orders |
| Org staff | Every vendor of their org: orders, products, store page; read members |
| Org owner | Staff rights + manage members (the last owner can't be removed or demoted) |
| Super admin | Platform screens; every vendor's screens directly (owner rights); "act as" a vendor |

## Other websites (`/v1`)
A website is a row in `api_clients`, managed by super admins only. Its key is public and says who is calling, it proves nothing: a script
can send any `Origin`. So a key allows only what a shopper can do. What protects people's data are the `Cart-Token` and the `Order-Key`:
random, stored as hashes, sent as headers because addresses are logged. The off switch stops a website at once.

## Masquerade ("act as")
State on the server session (`acting_vendor_id`, `acting_started_at`), max 2 h, ends on exit or sign-out. While
acting, `/admin/platform/*` answers 403. The web shows a teal banner with Exit.

## Audit
Every non-GET request by a super admin is written to `admin_audit` by `auditSuperAdmin` (vendor from the path, else
the vendor acted as, else none). New admin routes must stay inside the `adm` group to be audited.

Verified against: `s-shop-api` (`/v1`, plan S); `main` @ 72155b4 (the rest); Origin check: `m-vendor-sites` @ `yangla.store` update
