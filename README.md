# CounterStock (preview snapshot)

Independent **preview** repository. Not linked to the production GitHub remote, Vercel project, domain, or database.

Infrastructure runbook: [`docs/PREVIEW_INFRASTRUCTURE.md`](./docs/PREVIEW_INFRASTRUCTURE.md).

---

# BKG Stock (greenfield)

Clean Next.js + TypeScript + **PostgreSQL** implementation of BKG Stock / CounterStock.

Legacy template codebase: `/home/parrot/bkg-stock` (archived reference only).

## Architecture

- **Modular monolith** — UI in `app/` + `components/`; business rules in `server/`; no separate backend Day 1
- **JWT cookie** `session_id` payload = `{ userId }` only; role from DB
- **RBAC** — full matrix in `lib/rbac` + store membership in `server/tenancy` (see [`docs/RBAC.md`](./docs/RBAC.md))
- **Prisma + Postgres** with migrations (not Mongo)

See `docs/` for store-centric product architecture and user stories.

## Start local (every day)

From this directory:

```bash
npm run dev:up
```

That script starts Postgres (`:5435`), applies migrations, and runs the Next.js dev server.

| Command | When to use |
|---------|-------------|
| `npm run dev:up` | Day-to-day start |
| `npm run dev:up:seed` | Start + (re)seed explore demo data |
| `bash scripts/dev-up.sh --reset` | Wipe DB + explore seed, then start |
| `bash scripts/dev-up.sh --install` | Also run `npm install` |
| `npm run dev:down` | Stop Postgres only |

Then open http://localhost:3000/login

### Manual steps (same as the script)

```bash
# 1) Install (first time / after lockfile change)
npm install

# 2) Env (first time only)
cp .env.example .env
# JWT_SECRET: openssl rand -base64 32
# DATABASE_URL must use port 5435:
# postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public

# 3) Postgres
docker compose up -d

# 4) Migrate (+ optional seed)
npx prisma migrate deploy
npm run db:seed                 # explore demo
# or wipe + seed:
#   npm run demo:reset          # explore
#   npm run demo:reset:empty    # onboarding walkthrough

# 5) App
npm run dev
```

### If you saw these errors

| Error | Cause | Fix |
|-------|--------|-----|
| `Bind for :::5432 failed: port is already allocated` | Another Postgres (e.g. audiovintage) owns 5432 | We map **5435→5432**; recreate container with compose above |
| `P1000: Authentication failed … credentials for bkg` | Prisma hit the *wrong* Postgres on 5432 | Point `DATABASE_URL` at **localhost:5435** |
| `Environment variable not found: DATABASE_URL` on seed | `tsx` alone did not load `.env` | Use `npm run db:seed` (`prisma db seed`) |
| Dev on port 3001 | Legacy app still on 3000 | Stop the old `next` process or keep using 3001 |
Then open http://localhost:3000/login

| Account | Password | After login |
|---------|----------|-------------|
| `admin@bkg.local` | `12345678` | **explore:** Demo Store → `/workspace` · **empty:** Create store |
| `operator@bkg.local` | `12345678` | **explore:** Demo Store · **empty:** `/waiting` until added to a store |
| `owner@buildright.local` | `12345678` | **client:** BuildRight Main Shop → `/workspace` → Till |
| `cashier@buildright.local` | `12345678` | **client:** Till / counter operator |
| New `/register` user | (yours) | `/waiting` until assigned to a store |

**Hardware POS client demo:** `npm run demo:reset:client` — single shop, priced catalogue, opening stock. See [`docs/DEMO_ONBOARDING.md`](./docs/DEMO_ONBOARDING.md).

**Empty onboarding tip:** `npm run demo:reset:empty`, sign in as admin, create their store, then follow the **Get this store ready** checklist on Overview.

Product scope: **admin + operator logins**; suppliers & customers are **records**. See [`docs/PRODUCT_SCOPE.md`](./docs/PRODUCT_SCOPE.md).

Health check: http://localhost:3000/api/health

Useful checks:

```bash
npm run typecheck
npm run test
npm run lint
```

## Project layout

```
app/                 # Routes & thin API handlers
components/          # UI only (no Prisma)
server/              # Domain modules (identity, …)
lib/                 # env, auth helpers, rbac, validations, brand
prisma/              # schema + migrations + seed
docs/                # Product architecture (copied from legacy)
```

## Deploy (live demo for your boss)

**Do not use GitHub Pages** — this app needs Node + Postgres.

Recommended: **Vercel (app) + Neon (Postgres) + private GitHub repo.**  
Full steps: [`docs/DEPLOY.md`](./docs/DEPLOY.md).

**Boss walkthrough (smoke test + WhatsApp cost):** [`docs/BOSS_DEMO_SMOKE_TEST.md`](./docs/BOSS_DEMO_SMOKE_TEST.md).

## Engineering rules

Read [CONTRIBUTING.md](./CONTRIBUTING.md) before adding features.

## Phases

| Phase | Scope |
|-------|--------|
| 0 (now) | Scaffold, auth, health, User/Store schema stubs |
| 1 | Store membership + active store |
| 2 | Catalog + inventory |
| 3 | Orders / invoices / Stripe |


Today we've been working on the foundation that moves BKG Stock toward being a proper multi-tenant SaaS product rather than just an inventory application.

The main change is that we're establishing the Organization as the actual customer boundary. Stores, catalogue, inventory and operational data now belong to the appropriate organization, and users access that data through their organization membership and store permissions.

This is also directly connected to the pricing model we're building toward. Instead of treating a plan as something attached to an individual user, the subscription will belong to the organization. That gives us a clean foundation for pricing around things like the number of stores, active users/seats, and eventually specific features or usage limits.

So the work we're doing now isn't really the pricing UI itself. We're building the infrastructure that will allow us to enforce whatever pricing model we decide on safely.

The direction is essentially: organization as the customer → subscription as the commercial relationship → stores and seats as measurable limits → features as entitlements → eventually self-service signup and upgrades.

Once that foundation is stable, implementing the actual pricing tiers becomes much more straightforward because the system already understands who the customer is, what they have, and what they're entitled to use.
