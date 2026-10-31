# CounterStock Preview — Independent Infrastructure

**Status:** Repository snapshot established. Neon database and Vercel project await explicit provisioning approval / credentials.

This document is the runbook for the **preview** environment only. It must not be used against production (`bkg-stock-app` / `bkg-stock-app.vercel.app`).

## Isolation contract

| Asset | Production | Preview |
|-------|------------|---------|
| GitHub repo | `GeogreyMbugua/bkg-stock-app` | `counterstock-preview` (this repo) |
| Vercel project | Existing production project | New project (not yet created) |
| Domain | `bkg-stock-app.vercel.app` (+ any custom) | Generated `*.vercel.app` only |
| Postgres | Production Neon (or equivalent) | Separate Neon **project** |
| Secrets | Production | Newly generated only |

This repository began as an **independent baseline snapshot** of a local working tree (committed + modified + untracked source). It does **not** inherit the production Git remote or commit history.

## Git history strategy

1. Copy working tree (excluding `.git`, `node_modules`, `.next`, `.env*`, `.vercel`).
2. `git init` → single baseline commit on `main`.
3. Push only to the preview GitHub remote.
4. Never add `GeogreyMbugua/bkg-stock-app` as a remote.

## Required environment variables

### Required for startup / DB / auth

| Variable | Class | Preview guidance |
|----------|-------|------------------|
| `DATABASE_URL` | Required — DB | Neon **pooled** URL for the preview project only |
| `DIRECT_URL` | Required — migrations | Neon **direct** (non-pooler) URL for the same preview project |
| `JWT_SECRET` | Required — auth | Fresh `openssl rand -base64 32` — never reuse production |
| `NEXT_PUBLIC_APP_URL` | Required — links / OAuth | Exact preview deployment origin, e.g. `https://counterstock-preview.vercel.app` |

### Optional integrations (prefer disabled or sandbox)

| Variable | Class | Preview guidance |
|----------|-------|------------------|
| `RESEND_API_KEY` | Optional — email | Omit → console transport in non-production; or Resend test domain |
| `EMAIL_FROM` | Optional — email | Preview-only from-address if Resend enabled |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional — OAuth | Separate Google OAuth client with preview callback URL, or leave unset |
| `STRIPE_*` / `NEXT_PUBLIC_STRIPE_*` | Optional — payments | Stripe **test** mode keys only, or leave unset (Free entitlements still work) |
| `GROQ_API_KEY` / `OPENROUTER_API_KEY` | Optional — import AI | Omit or use low-quota sandbox keys |
| `SELF_SERVE_ENABLED` | Optional — flags | Keep unset/`false` unless testing signup |

### Development-only

Local Docker Postgres (`localhost:5435`) via `docker-compose.yml` — never point preview Vercel at local Docker.

## Prisma ↔ Neon wiring (verified)

| Item | Value |
|------|--------|
| Prisma Client / CLI | 6.19.x (`directUrl` supported) |
| `datasource.url` | `env("DATABASE_URL")` — use Neon **pooled** (`-pooler`) for app runtime |
| `datasource.directUrl` | `env("DIRECT_URL")` — use Neon **direct** (non-pooler) for migrate |
| Provider | `postgresql` |
| Local Docker reference | Postgres **16** (`postgres:16-alpine`) |
| Vercel binary target | `rhel-openssl-3.0.x` already in schema |
| SSL | Neon URLs include `sslmode=require` — keep it |
| Migrations | 31 folders under `prisma/migrations/` (do not `db push`) |

`npm run build` runs `prisma generate && prisma migrate deploy && next build`, so Vercel **must** have both DB URLs at build time.

## Neon console setup (manual)

1. Neon → **New project** → name `counterstock-preview` (never reuse production project/branch).
2. Prefer Postgres **16** (matches local Docker).
3. Note the **region** (use the same region later for Vercel functions if offered).
4. Connection details → copy:
   - **Pooled** → `DATABASE_URL`
   - **Direct** → `DIRECT_URL`
5. Confirm the hostnames differ from production (different Neon project id in the hostname).

### Exact migrate + seed commands (run only after target verification)

From `/home/parrot/pos/counterstock-preview`, using a **local gitignored** `.env` (or exported vars) that point **only** at the new Neon project:

```bash
# 1) Identity checks — expect neon.tech hosts for *this* preview project only
node -e 'const u=new URL(process.env.DATABASE_URL); console.log({dbHost:u.hostname,db:u.pathname})'
node -e 'const u=new URL(process.env.DIRECT_URL); console.log({directHost:u.hostname,db:u.pathname})'
npx prisma db execute --stdin <<<'SELECT current_database() AS db, version() AS pg_version;'

# 2) Migrate (non-destructive apply of pending migrations)
npx prisma migrate deploy
npx prisma migrate status

# 3) Synthetic seed (BuildRight) — prefer explicit mode
SEED_MODE=client npx prisma db seed
# or: npm run db:seed:client

# 4) Verify synthetic rows (no secret printing)
npx prisma db execute --stdin <<'SQL'
SELECT 'org' AS k, COUNT(*)::text AS v FROM "Organization" WHERE id = 'org_buildright_client_demo'
UNION ALL SELECT 'users', COUNT(*)::text FROM "User" WHERE email LIKE '%@buildright.local'
UNION ALL SELECT 'products', COUNT(*)::text FROM "Product" WHERE "organizationId" = 'org_buildright_client_demo'
UNION ALL SELECT 'barcodes', COUNT(*)::text FROM "ProductBarcode" WHERE "organizationId" = 'org_buildright_client_demo';
SQL
```

**Forbidden against Neon preview (and always against production):**

- `prisma db push`
- `prisma migrate reset` / `npm run demo:reset*`

### Seed safety (`SEED_MODE=client`)

| Behaviour | Detail |
|-----------|--------|
| Idempotent? | **Mostly yes** — users/org/subscription/members/prices/PSC/barcodes upsert; store/warehouse/products create-if-missing; quantityMode/unitLabel updated on existing products |
| Destructive? | **No deletes** in `prisma/seed.ts` |
| Safe to re-run? | Yes on an empty or already-seeded BuildRight demo DB |
| Not a wipe | Does not clear unrelated rows; does not replace production dumps |

## Vercel project setup (dashboard — CLI currently absent)

1. [vercel.com/new](https://vercel.com/new) → Import **`geogrey12muiruri/counterstock-preview` only**.
2. Project name: `counterstock-preview`.
3. Framework: Next.js · Root: `.` · Install: `npm ci` · Build: `npm run build` (from `vercel.json`).
4. **Do not** add `bkg-stock-app.vercel.app` or any production custom domain.
5. Environment variables — scope **Preview** first (and Production of *this* project only if you promote `main`):

| Name | Notes |
|------|--------|
| `DATABASE_URL` | Neon pooled preview |
| `DIRECT_URL` | Neon direct preview |
| `JWT_SECRET` | Fresh secret (`openssl rand -base64 32`) |
| `NEXT_PUBLIC_APP_URL` | Exact deployment origin after first URL is known (may need a second deploy) |

6. Omit Resend / Google / Stripe / AI keys for the first deploy (safe defaults).
7. Enable **Deployment Protection** (Vercel Authentication).
8. Function region: match Neon region when Vercel offers a choice.
9. Deploy from `main` (or a dedicated preview branch). Do **not** run `vercel --prod` against the production project.

### C. Post-deploy smoke (synthetic data only)

- `GET /api/health` → `database: ok`
- Login: `owner@buildright.local` / `cashier@buildright.local` (seed password)
- Till: scan `5901234123457` or SKU `EL-SW-1G`
- Inventory identify + receive; register/list barcodes on product hub
- Confirm camera WASM loads on the **deployed** HTTPS origin (jsDelivr by default)

## Recommended application-level safeguards (design only — needs approval)

Not implemented. Smallest useful set for review:

1. **`APP_ENV=preview`** (or reuse `VERCEL_ENV`) required in hosted preview; document operator expectation.
2. **Allowlist file / env** `PREVIEW_DB_HOST_SUFFIX` — refuse boot/migrate if `DATABASE_URL` host does not end with the configured suffix (not a bare `neon.tech` check alone).
3. **Deny-list** of known production hosts (JWT cookie domain / `NEXT_PUBLIC_APP_URL` / DB host) via env, not hardcoded repo constants that rot.
4. **Operator checklist** before any `migrate deploy` (printed in this doc).
5. Do **not** treat hostname substring alone as the security boundary — combine with separate Neon project credentials and Vercel project isolation.

Do not hardcode Neon account IDs without review.

## CSP / WASM (barcode)

- Package: `barcode-detector@3.2.3` → dependency `zxing-wasm@3.1.6`.
- Default load: WASM fetched from `https://fastly.jsdelivr.net/npm/zxing-wasm@…`.
- Self-hosting: supported via `prepareZXingModule` / `setZXingModuleOverrides`.
- App currently has **no** Content-Security-Policy headers in `next.config.ts` / middleware.
- **Do not** weaken CSP if one is added later without allowing `wasm-unsafe-eval` (or equivalent) and the chosen WASM origin — prefer self-hosting under the app origin.

## External integration isolation matrix

| Integration | Preview recommendation |
|-------------|------------------------|
| Postgres | Dedicated Neon project |
| Auth JWT | New secret |
| Resend email | Disabled (console) or sandbox |
| Google OAuth | Separate client or disabled |
| Stripe | Test keys or disabled |
| Cloudinary images | `next.config` hosts a specific cloud name — review before enabling uploads; no upload integration required for core preview |
| Webhooks | Stripe webhook only if test endpoint wired to preview URL |
| Scheduled jobs | None in-app today |

## Seed guidance

Prefer `SEED_MODE=client` for a single identifiable demo shop, or `explore` for multi-tenant demos. Never restore production dumps.
