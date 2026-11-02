# Evidence log — system properties (learning, not client pitch)

Working notes for answering “scalability / correctness / ops” questions from **what the code does today**.  
Update this when we run experiments or change the critical path. Not a substitute for architecture docs.

**Codebase snapshot:** branch `counterstock/pos-and-ui` · modular monolith (Next.js + Prisma + Postgres/Neon + Vercel)

---

## How to read this

| Column | Meaning |
|--------|---------|
| Claim | Engineering statement we would make to a technical client |
| Evidence | File / symbol / test that proves it |
| Limit | What this does *not* prove |
| Next experiment | Practical check we can run together |

---

## 1. Architecture shape

| Claim | Evidence | Limit | Next experiment |
|-------|----------|-------|-----------------|
| Day-1 system is a **modular monolith**: thin HTTP → `server/*` → Prisma → Postgres | `docs/GREENFIELD_ARCHITECTURE.md`; e.g. `app/api/pos/checkout/route.ts` → `completePosSale` | Does not prove horizontal scale of the app tier | Trace one till sale in logs from route → checkout → stock movements |
| Deploy path is **Vercel app + Neon Postgres**; migrate on build | `package.json` `build`: `prisma generate && prisma migrate deploy && next build`; `docs/DEPLOY.md`; `prisma/schema.prisma` `directUrl` | No multi-region / HA story | Hit `/api/health` on preview; note cold vs warm latency |
| DB access expects a **pooled** URL for the app | schema comment + `.env.example` DATABASE_URL vs DIRECT_URL | Not Prisma Accelerate | Confirm preview env uses pooler host |

---

## 2. Multi-tenant isolation (“more shops”)

| Claim | Evidence | Limit | Next experiment |
|-------|----------|-------|-----------------|
| Tenant boundary is **Organization**; operations are **store-scoped** | `prisma/schema.prisma` Organization → Store; catalogue context | Nullable `organizationId` still expanding on some tables | Attempt cross-org ID in API (staging) — expect 404 |
| Catalogue org is **derived from store**, not from a spoofable cookie | `server/catalogue/catalogue-context.ts` `resolveCatalogueContext` | — | Read test names in `catalogue-isolation.test.ts` |
| Cross-org operational reads fail closed | `server/tenancy/operational-isolation.test.ts`; `store-access.isolation.test.ts`; `pos-queries` store isolation | UI bugs could still leak labels if a bug bypasses server | Run: `npx vitest run server/tenancy server/catalogue/catalogue-isolation` |

**Scalability translation:** “scale to more shops” here means **correct isolation under more orgs/stores**, not sharding yet.

---

## 3. POS correctness under retries / double-click

| Claim | Evidence | Limit | Next experiment |
|-------|----------|-------|-----------------|
| Checkout is **one DB transaction**: fulfilled order + reserve + consume | `server/pos/pos-checkout.ts` `completePosSale` → `prisma.$transaction` | Long carts hold locks longer | Time checkout with 1 vs 20 lines on preview |
| **Idempotent** on `(storeId, idempotencyKey)` with payload hash | schema unique; `hashPosCheckoutPayload`; P2002 replay path; `pos-checkout.idempotency.postgres.test.ts` (“concurrent same-key… one sale”) | No TTL cleanup; not Redis; not cross-store | Re-run `npm run test:pos:pg` (or vitest file) and paste pass output here |
| Client sends UUID key; UI disables while pending | `components/pos/TillWorkspace.tsx` `idempotencyKeyRef` | UI alone is not enough — server unique is the guarantee | Double-click Complete in demo; confirm one receipt |
| Server **ignores client unit prices**; uses store sell prices | `resolveAuthoritativeLinePrices`; test “ignores any attempt to undercharge” | — | Tamper client payload in DevTools; expect server prices |

---

## 4. Same-store throughput (first real scale choke)

| Claim | Evidence | Limit | Next experiment |
|-------|----------|-------|-----------------|
| Receipt numbers are allocated under **`Store … FOR UPDATE`** | `allocateReceiptNumber` in `pos-checkout.ts` | Serializes checkouts **per store** for the lock duration | Two concurrent distinct checkouts same store; measure wait (scripted) |
| Stock lines take **row locks** (`FOR UPDATE`) with ordered locking | `server/inventory/reserve-stock.ts`; invariant tests for deadlock avoidance | Correctness over throughput | Concurrent sales of same SKU: one wins / one insufficient stock |

**Scalability translation:** client “many tills in one shop” hits **lock serialization** before “we need microservices.”

---

## 5. Inventory invariants

| Claim | Evidence | Limit | Next experiment |
|-------|----------|-------|-----------------|
| Single apply path for movements | `applyStockChange` | All writers share the pattern — contention is centralized | — |
| Postgres suite covers reserve/consume/concurrent/deadlock cases | `inventory-invariant.postgres.test.ts` (cases 1–17 family) | Needs a real Postgres URL to run | Run and attach exit code + failing case if any |

---

## 6. RBAC / “cashier”

| Claim | Evidence | Limit | Next experiment |
|-------|----------|-------|-----------------|
| Till gated by `pos.checkout` + `canInStore` | `permissions.ts`; `completePosSale`; `organization-permissions.ts` | OPERATOR is broad (stock/pricing/purchasing too) | Login as cashier-like user if seeded; list allowed nav |
| Dedicated cashier role explicitly **out of scope** for Phase 1 | `docs/POS_SCOPE_OVERVIEW.md`; `POS_PHASE1.md` BD-6 | Scale of *staff trust* ≠ scale of *throughput* | Decide with client: role split before or after multi-till load |

---

## 7. Sync vs async

| Claim | Evidence | Limit | Next experiment |
|-------|----------|-------|-----------------|
| No job queue in dependencies | `package.json` (no Bull/Inngest/etc.) | Heavy work stays on the HTTP request | — |
| Catalogue import capped at **500 rows**, sync, `maxDuration` 60s | `MAX_IMPORT_ROWS` in `product-import-service.ts`; import route | 10× catalogue onboarding will need async/chunked jobs | Import 500 vs 501 rows; record error message |

---

## 8. Observability today

| Claim | Evidence | Limit | Next experiment |
|-------|----------|-------|-----------------|
| Health = process + `SELECT 1` | `app/api/health/route.ts` | No p95 checkout, lock wait, or error budget | `curl -w '%{time_total}\n' …/api/health` warm vs cold |
| No Sentry/OTel in app deps | `package.json` | Cannot *prove* latency under load yet | Add a manual timing table below after first load test |

### Manual timing log (fill as we run)

| Date | Scenario | n | p50 | p95 | Notes |
|------|----------|---|-----|-----|-------|
| — | GET `/api/health` warm | | | | |
| — | POS checkout 1 line | | | | |
| — | POS checkout 10 lines | | | | |
| — | 2 concurrent checkouts same store | | | | |

---

## 9. Explicit non-goals (v1 honesty)

From `docs/POS_SCOPE_OVERVIEW.md` / `POS_PHASE1.md` / `INVENTORY_PHASE1.md`:

- No offline POS, returns/voids, split tender, STK push payments, till cash-up sessions  
- No dedicated cashier-only role (yet)  
- Idempotency: no Redis-only store, no key TTL cleanup  
- Inventory: no lots/serials / full audit bus in Phase 1  

---

## 10. Working answer to “we need scalability”

**Evidence-based meaning for *this* product today:**

1. **More organizations/stores** → isolation tests + org/store-scoped writes (strength).  
2. **More concurrent tills in one store** → limited by `Store FOR UPDATE` + inventory row locks (known choke).  
3. **Larger catalogues / history** → list UIs paginate in places; inventory balance listing still **load-then-slice** in memory (`inventory-balance-queries.ts` `filtered.slice`) — breaks before checkout locks for huge catalogues.  
4. **More features/devs** → `server/*` module boundaries help; missing ADRs/metrics for ops scale.  
5. **Not claimed:** multi-region active-active, infinite import, Netflix-level RPS.

---

## Change log

| Date | What we verified | Result |
|------|------------------|--------|
| 2026-11-01 | Code review of checkout, isolation tests, health, import caps, FOR UPDATE receipt alloc | Claims above grounded in source; no load numbers yet |
