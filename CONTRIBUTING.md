# Contributing — BKG Stock (greenfield)

## Hard rules

1. **No Prisma (or `server/`) imports in `components/`** — UI talks to API routes or receives RSC props.
2. **API `route.ts` files stay thin** — parse input → call `server/*` → return JSON. No business rules in handlers.
3. **Auth ≠ authorization** — JWT is `{ userId }` only. Load role from DB; use `can` / `requirePermission` / `canInStore` (see `docs/RBAC.md`).
4. **Public register creates a Free workspace owner (`admin`)** — invited operators are `user`.
5. **Stock/money mutations use Prisma transactions** (when those modules land).
6. **Validate with Zod** at the API boundary (`lib/validations`).
7. **Prefer migrations** — `prisma migrate dev` / `migrate deploy`. Do not rely on `db push` for shared environments.

## Suggested workflow

1. Branch from `main`
2. Implement + unit test domain logic under `lib/` or `server/`
3. Run (locally): `npm run typecheck && npm run test && npm run lint`
4. Open a PR with a short “why”

## Commit style

Conventional Commits preferred: `feat:`, `fix:`, `docs:`, `chore:`, `test:`.

## What not to port from legacy

- Redis + TanStack densify / patch cache machinery
- Blanket `force-dynamic` on every page
- Mongo-specific ObjectId patterns
- Fat “god” API routes

Product rules (store scope, reserve/fulfill, partial pay) come from `docs/` — re-implement cleanly.
