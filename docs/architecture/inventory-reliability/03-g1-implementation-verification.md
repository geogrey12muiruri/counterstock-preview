# G1 Implementation Verification (Independent, Read-Only)

| Field | Value |
|---|---|
| **Verification date** | 2026-11-07 |
| **Repository baseline** | Branch `main`, HEAD `4cb0261966b2560098bbf8909fd1a6dae22c799b` |
| **Final status** | `VERIFIED — READY FOR NON-PRODUCTION MIGRATION REHEARSAL` |

This report independently verifies the G1 opening-stock exclusivity implementation against source, migration SQL, and tests. It does **not** claim G1 is database-enforced in any environment until the migration is applied. No migrations were applied during this verification. No application, schema, test, or database contents were modified (except creation of this document).

---

## 1. Repository state inspected

### Working tree (relevant)

**Pre-existing dirty (non-G1):** Setup Agent, Service catalogue Phase 1 (`prisma/schema.prisma` bulk), nav/RBAC, commitment-eligibility, POS/order/transfer/purchasing test touch-ups, untracked setup-agent/docs/agents.

**G1-related changes verified:**

| Path | Role |
|---|---|
| `server/inventory/apply-stock-change.ts` | Post-lock exclusivity assert for `OPENING_STOCK` |
| `server/inventory/inventory-commands.ts` | `initializeOpeningStock` uses shared engine; maps G1 P2002 |
| `server/inventory/opening-stock-exclusivity.ts` | Assert + index-scoped P2002 detector |
| `server/inventory/reserve-stock.ts` | `lockInventoryBalance` ensureRow + `FOR UPDATE` (unchanged pattern; used by G1) |
| `prisma/migrations/20261107160000_g1_opening_stock_exclusivity/migration.sql` | Duplicate abort + partial unique index |
| `prisma/verification/g1_opening_stock_duplicates.sql` | Operator read-only duplicate query |
| `prisma/schema.prisma` | **G1-only addition:** comment on `StockMovement` documenting SQL-owned index; remainder of diff is pre-existing Service Phase 1 dirty work |
| Tests + `docs/INVENTORY_PHASE1.md` + `02-g1-opening-stock-exclusivity.md` | Coverage and notes |

Diffs inspected with `git diff HEAD` on the inventory command/engine files and schema comment lines. Completion-report claims were not taken as authority.

---

## 2. Transaction guarantee findings

### Exact sequence for `initializeOpeningStock`

All of the following use the **same** Prisma interactive transaction client (`tx`) passed into `applyStockChange` / `lockInventoryBalance`:

1. **Transaction begins** — `prisma.$transaction(…, { maxWait: 20_000, timeout: 20_000 })` in `initializeOpeningStock`.
2. **Gates (same txn)** — `assertStockInAllowed(tx, …)` (`FOR SHARE` on Sku + commitment/physical gates).
3. **Ensure balance row** — `lockInventoryBalance(tx, warehouseId, skuId)` with default `ensureRow: true` runs  
   `INSERT INTO "InventoryBalance" (…) ON CONFLICT ("warehouseId", "skuId") DO NOTHING` via `tx.$executeRaw`.
4. **Lock balance** — same function then `SELECT … FOR UPDATE OF b` via `tx.$queryRaw` on that warehouse×SKU row.
5. **Existing opening check** — `assertOpeningStockNotYetSet(tx, …)` (`stockMovement.findFirst` for `OPENING_STOCK`) **only when** `movementType === "OPENING_STOCK"`.
6. **Insert opening movement** — `tx.stockMovement.create(…)`.
7. **Update balance** — `tx.inventoryBalance.update({ quantityOnHand })`.
8. **Commit** — interactive transaction resolves.

**Confirmed:** Exclusivity assertion runs **after** balance lock and **before** movement insert, on the same `tx`. The previous race (check before lock) has been removed from `initializeOpeningStock`.

### Shared-engine coverage

Any caller that posts opening stock through `applyStockChange(…, { movementType: "OPENING_STOCK" })` receives the assert. Production opening writes go through `initializeOpeningStock` (manual API, inventory import opening mode, onboarding, setup-agent wrappers).

**Limitation (documented, not a G1 code defect):** `prisma/seed.ts` (and some tests) can insert `OPENING_STOCK` via direct `stockMovement.create`, bypassing the application assert. After migration, the **partial unique index** still constrains those paths.

---

## 3. Absent-balance concurrency analysis

### How `ensureRow` works

`lockInventoryBalance` (default `ensureRow: true`):

1. Attempts insert of a **0/0** balance for `(warehouseId, skuId)`, org id looked up from warehouse→store.
2. Unique conflict on `InventoryBalance (warehouseId, skuId)` → `DO NOTHING`.
3. Selects that row `FOR UPDATE OF b`.

Both the insert and the `FOR UPDATE` execute on the **caller’s transaction connection**.

### Two concurrent openers, no pre-existing balance

Under PostgreSQL **READ COMMITTED** (Prisma interactive transaction default):

1. Both transactions may race the ensure-row `INSERT`. One inserts; the other waits on the unique key / then `DO NOTHING` after the first commits or, if the first still holds the row, proceeds to `FOR UPDATE` and waits for the first’s row lock.
2. `FOR UPDATE` serializes writers on the **same** balance row once it exists. A bare `FOR UPDATE` on a non-existent row would not lock anything; ensure-row exists specifically so a durable row is present before locking.
3. Winner: assert (no opening) → insert `OPENING_STOCK` → update on-hand → commit.
4. Loser: after acquiring `FOR UPDATE`, `findFirst` under READ COMMITTED observes the committed opening → `OPENING_ALREADY_SET` (application path). If the app assert were skipped, the partial unique index (once applied) would reject a second insert.

**Independently verified from code + PG locking semantics:** absent-balance openers are serialized by ensure-row + `FOR UPDATE`, not by “checking before lock.” No advisory lock is required for this design.

**Not independently re-executed in this verification pass:** the prior completion report’s vitest Postgres runs. Test **source** was inspected; claims of prior green concurrent runs are treated as supporting evidence, not re-run here.

### Existing zero-balance row

Same `FOR UPDATE` path without a competing insert; concurrent openers still serialize on the balance row. Covered by dedicated test design (pre-call `lockInventoryBalance` then `Promise.all` two openings).

---

## 4. Migration correctness findings

File: `prisma/migrations/20261107160000_g1_opening_stock_exclusivity/migration.sql`

| Check | Result |
|---|---|
| Physical columns `"warehouseId"`, `"skuId"` | Match schema / prior migrations |
| Predicate `"movementType" = 'OPENING_STOCK'` | Matches Postgres enum `StockMovementType` created as `'OPENING_STOCK'` in `20260909093833_inventory_balance_stock_movement` |
| Partial unique index | `CREATE UNIQUE INDEX "StockMovement_opening_stock_warehouse_sku_key" ON "StockMovement" ("warehouseId", "skuId") WHERE "movementType" = 'OPENING_STOCK'` — enforces one opening per warehouse×SKU; other movement types unaffected |
| Duplicate precondition | `DO $$ … $$` counts groups with `COUNT(*) > 1` **before** `CREATE UNIQUE INDEX`; `RAISE EXCEPTION` with sample pairs; **no** DELETE/UPDATE of movements |
| Safe when no duplicates | Precondition no-ops; index create succeeds |
| Conventions | Matches SQL-owned constraint style (e.g. M10 abort-on-violation); Prisma cannot express partial unique as `@@unique` — schema comment documents ownership |

Operator query `prisma/verification/g1_opening_stock_duplicates.sql` uses the same grouping predicate as the migration precondition.

**Migration not applied** in this verification. Database uniqueness is therefore **not** live in any environment validated here.

---

## 5. Error mapping findings

`isOpeningStockUniqueViolation` requires Prisma `P2002` **and** the index name `StockMovement_opening_stock_warehouse_sku_key` in `meta.constraint`, `meta.target` (string or array), or `message`.

| Case | Assessment |
|---|---|
| Unrelated Sku unique P2002 | Not mapped (unit-tested) |
| Constructed G1 index target/constraint | Mapped (unit-tested) |
| `initializeOpeningStock` catch | Returns `{ ok: false, code: "OPENING_ALREADY_SET", status: 409 }` |
| App assert path | Throws `InventoryError` → `toErr` → same domain code |
| Import opening rows | Call `initializeOpeningStock`; import test asserts `OPENING_ALREADY_SET` surfaces on row failure |

**Ambiguity / limitation:** Live Prisma metadata for a **partial unique index** violation can vary by Prisma/Postgres version (constraint name vs fields-only `target`). Matching is intentionally **index-name-scoped**, which is correct if the name appears, but a fields-only `target: ["warehouseId","skuId"]` **without** the index name would **not** map (would surface as an unhandled P2002 / thrown error). That is safer than over-broad mapping, but should be confirmed during non-production rehearsal by forcing a unique-index collision (e.g. raw second insert) and inspecting the actual Prisma error shape.

No evidence of raw DB error strings being returned on the successful mapping path.

---

## 6. Test coverage assessment

### Unit / mocked (source reviewed)

- First `OPENING_STOCK` allowed after lock; second rejected without write (`apply-stock-change.test.ts`).
- Sequential domain mapping via mocked `applyStockChange` rejection; G1 P2002 mapped; unrelated P2002 not mapped (`inventory-commands.integration.test.ts`).
- Import surfaces `OPENING_ALREADY_SET` (`inventory-import-service.test.ts`).
- Detector unit tests (`opening-stock-exclusivity.test.ts`).

### PostgreSQL concurrency tests (source reviewed)

File: `opening-stock-exclusivity.postgres.test.ts`

- Uses real `initializeOpeningStock` → real `prisma.$transaction` (separate interactive transactions per call).
- Concurrent cases use `Promise.all([initializeOpeningStock(…), initializeOpeningStock(…)])` — **independent overlapping transactions**, not sequential mocks.
- Covers: sequential second reject; concurrent **absent** balance; concurrent **pre-created zero** balance; asserts exactly one `OPENING_STOCK`, on-hand equals winner quantity (not sum).

### Gaps / races not covered by tests

| Gap | Notes |
|---|---|
| Live unique-index collision → P2002 mapping | Requires migration applied; not proven end-to-end |
| Direct `stockMovement.create` of second opening | Seed/admin bypass of engine |
| Triple+ concurrent openers | Two-way concurrency only |
| Isolation levels other than READ COMMITTED | Not used by app |
| Migration abort path with seeded duplicates | Not executed (read-only verification) |

---

## 7. Outstanding risks

1. **Partial unique index not yet applied** — DB layer inactive until migrate.  
2. **P2002 metadata shape** — confirm index name appears in live errors during rehearsal.  
3. **Non-engine writers** (seed/scripts) — rely on index after migration.  
4. **`prisma/schema.prisma` dirty overlap** — G1 comment coexists with uncommitted Service Phase 1 schema; keep G1 migration independent when promoting.  
5. **Interactive txn timeouts** — opening uses 20s timeout to tolerate lock wait; operational monitoring still advisable under heavy contention.

None of these block a **non-production** migration rehearsal of the G1 SQL as written.

---

## 8. Non-production migration rehearsal procedure

Do **not** run against production. Commands marked **verified** appear in `package.json`; others are **proposed** operator steps.

### 1. Backup and recovery prerequisites

- **Proposed:** Snapshot / backup the non-production database (host/provider tooling) before migrate.  
- **Proposed:** Confirm restore drill for that environment.  
- **Verified scripts (destructive — use only on disposable DBs):** `npm run demo:reset`, `demo:reset:empty`, etc. (`prisma migrate reset --force`) — **not** for rehearsing an additive G1 migrate on a shared non-prod with data you must keep.

### 2. Duplicate detection (read-only)

- **Proposed:** `psql "$DATABASE_URL" -f prisma/verification/g1_opening_stock_duplicates.sql`  
  (or equivalent SQL client). Do not invent a package script — none exists for this file.

### 3. Interpreting results

- **Empty result set:** safe to proceed to migrate.  
- **Rows returned:** each `(warehouseId, skuId, opening_count, movement_ids, …)` is a violator.

### 4. If duplicates are found

- **Stop.** Do not apply the migration.  
- Do **not** delete/merge movements without a separately approved reconciliation plan (D-G1).  
- Investigate which opening is authoritative; remediate via approved inventory procedures, then re-run the detection query.

### 5. Apply migration (non-production only)

- **Verified:** `npm run db:migrate:deploy` → `prisma migrate deploy`  
- **Verified (dev):** `npm run db:migrate` → `prisma migrate dev`  
- Ensure `DATABASE_URL` points at the **intended non-prod** database.  
- Expect migration `20261107160000_g1_opening_stock_exclusivity` to apply; abort message if duplicates slipped in.

### 6. Verify index exists

- **Proposed SQL:**
  ```sql
  SELECT indexname, indexdef
  FROM pg_indexes
  WHERE tablename = 'StockMovement'
    AND indexname = 'StockMovement_opening_stock_warehouse_sku_key';
  ```
  Confirm `indexdef` includes `UNIQUE` and `WHERE (("movementType")::text = 'OPENING_STOCK'::text)` or equivalent enum form.

### 7. Test duplicate opening rejection after migration

- **Proposed:** Via app/`initializeOpeningStock` — second open → `OPENING_ALREADY_SET`.  
- **Proposed:** Concurrent double-open smoke (two clients) — one success, one `OPENING_ALREADY_SET`, on-hand = one quantity.  
- **Proposed:** Optional raw second `INSERT` of `OPENING_STOCK` for same warehouse/SKU to confirm unique index + inspect Prisma/API error mapping.

### 8. Confirm unrelated movements still work

- **Proposed smoke:** receive (after opening), adjustment, transfer ship/receive, POS or counter sale on a stocked SKU — no new failures attributable to the index.  
- Partial unique index must not affect `RECEIPT` / `ADJUSTMENT` / `TRANSFER_*` / `SALE`.

### 9. Client generate (if needed)

- **Verified:** `npm run db:generate` / `postinstall` → `prisma generate` (schema comment-only; no Prisma client model change required for the SQL index).

---

## 9. Final status

### `VERIFIED — READY FOR NON-PRODUCTION MIGRATION REHEARSAL`

**Meaning:**

- Application lock ordering and post-lock exclusivity check are present and correct.  
- Absent-balance serialization is grounded in ensure-row + `FOR UPDATE` on a real balance row.  
- Migration SQL, enum predicate, duplicate abort, and schema documentation are correct.  
- Error mapping is intentionally narrow and unit-tested; live P2002 shape should be confirmed in rehearsal.  
- Postgres concurrency tests are designed as true overlapping transactions.

**Not claimed:**

- G1 is fully deployed.  
- The partial unique index is active in any database.  
- Production readiness without non-prod rehearsal and duplicate scan on the target environment.

---

## Confirmation (this verification task)

- No application code, Prisma schema, migrations, or tests were modified.  
- No migrations were applied.  
- No production or non-production databases were accessed for queries or writes.  
- Only document created: `docs/architecture/inventory-reliability/03-g1-implementation-verification.md`.  
- Pre-existing dirty worktree left intact.
