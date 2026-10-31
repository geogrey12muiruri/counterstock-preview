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

## Manual provisioning (awaiting approval)

### A. Neon (preferred)

1. Neon Console → **New project** → name e.g. `counterstock-preview` (separate from production).
2. Copy pooled + direct connection strings.
3. Set `DATABASE_URL` / `DIRECT_URL` in Vercel Preview (and Production **of this project only** if used).
4. From this repo (with preview URLs exported locally):

```bash
npx prisma migrate deploy
SEED_MODE=client npx prisma db seed   # synthetic BuildRight demo — not production data
```

Do **not** use `prisma db push` as a substitute for migrations.
Do **not** run `demo:reset*` against production.

### B. Vercel

1. Install/auth CLI or use dashboard: import **this** GitHub repo only.
2. Project name: `counterstock-preview`.
3. Framework: Next.js; build/install from `vercel.json` / `package.json`.
4. Do **not** attach the production domain.
5. Prefer Deployment Protection (Vercel Authentication) for the preview URL.
6. Env vars: Preview-scoped preferred; never import production team env blindly.

Build command (already in `package.json`):

```bash
prisma generate && prisma migrate deploy && next build
```

### C. Post-deploy smoke (synthetic data only)

- `GET /api/health` → `database: ok`
- Login with seed demo accounts (see seed output / README)
- Catalogue → register barcode → Till search/add → Inventory identify/receive
- Confirm camera WASM loads (see CSP section) on the **deployed** HTTPS origin

## Recommended application-level safeguards (not implemented — needs review)

1. Fail startup if `NEXT_PUBLIC_APP_URL` host matches known production hosts while `VERCEL_GIT_REPO_SLUG` is `counterstock-preview` (or inverse).
2. Optional allowlist: refuse `DATABASE_URL` hosts that match a configured production Neon project id.
3. Documented operator checklist before any `migrate deploy`.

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
