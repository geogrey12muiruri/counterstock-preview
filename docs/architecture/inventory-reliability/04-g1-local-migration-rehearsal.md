# G1 Local Development Migration Rehearsal

| Field | Value |
|---|---|
| **Date** | 2026-11-07 (local) / migration finished_at `2026-11-08 13:56:12 UTC` |
| **Authorization** | Local Docker development database only |
| **Final status** | `PASS WITH LIMITATIONS — FOLLOW-UP REQUIRED` |

---

## 1. Branch, HEAD, and working-tree state

| | Before / After |
|---|---|
| Branch | `main` |
| HEAD | `4cb0261966b2560098bbf8909fd1a6dae22c799b` (unchanged) |
| Working tree | Pre-existing dirty/untracked work preserved (Service Phase 1, Setup Agent, G1 source, etc.). **No application/schema/test edits during this rehearsal.** Only this report file added under `docs/architecture/inventory-reliability/`. |

---

## 2. Verified database identity (no credentials)

| Check | Result |
|---|---|
| Docker container | `bkg-stock-postgres` (image `postgres:16-alpine` per `docker-compose.yml`) |
| Host port mapping | `0.0.0.0:5435 → 5432/tcp` |
| Database name | `bkg_stock` |
| DB user (compose) | `bkg` |
| PostgreSQL | 16.15 (`x86_64-pc-linux-musl`) |
| In-container probe | `current_database()=bkg_stock`, accepting connections |
| Not production / Neon | Confirmed local Docker. **Default Prisma CLI datasource from `.env` points at Neon (`neondb` / `eu-central-1.aws.neon.tech`) — that remote was not used for apply.** |

**Critical env finding:** `npx prisma migrate status` / `migrate deploy` load `.env` and target **Neon**, ignoring a shell `DATABASE_URL` override in this environment. Therefore `npm run db:migrate:deploy` was **not** used.

---

## 3. Duplicate inspection

Ran `prisma/verification/g1_opening_stock_duplicates.sql` via:

`docker exec bkg-stock-postgres psql -U bkg -d bkg_stock -f -` (SQL piped).

**Result:** no rows / duplicate pair count `0`. Proceeded.

---

## 4. Migration command and outcome

### Why not `prisma migrate deploy`

1. Would connect to **Neon** (`.env`), not local Docker.  
2. Even on local, pending folder also contains `20261106130000_service_catalogue_phase1` (unrelated; not authorized). Local already had `20261105120000_setup_agent_sessions` applied; Service Phase 1 was still pending.

### Command used (local only)

```text
docker exec -i bkg-stock-postgres psql -U bkg -d bkg_stock -v ON_ERROR_STOP=1 \
  < prisma/migrations/20261107160000_g1_opening_stock_exclusivity/migration.sql
```

Then registered history with checksum `sha256` of the migration file:

```text
INSERT INTO _prisma_migrations (…, checksum, migration_name=20261107160000_g1_opening_stock_exclusivity, applied_steps_count=1, …)
```

**Outcome:** `DO` (precondition passed) + `CREATE INDEX` succeeded.

---

## 5. Migration history confirmation

Local `_prisma_migrations` (202611*):

| migration_name | finished_at |
|---|---|
| `20261105120000_setup_agent_sessions` | 2026-11-05 (pre-existing) |
| `20261107160000_g1_opening_stock_exclusivity` | 2026-11-08 13:56:12+00 |

`20261106130000_service_catalogue_phase1` was **not** applied (correct — out of scope).

Checksum prefix stored: `a7a3b8b33c8eee03…` (matches `sha256sum` of the migration SQL file).

---

## 6. Index definition and validity

```text
StockMovement_opening_stock_warehouse_sku_key
CREATE UNIQUE INDEX … ON public."StockMovement" USING btree ("warehouseId", "skuId")
  WHERE ("movementType" = 'OPENING_STOCK'::"StockMovementType")
indisvalid = true, indisready = true
```

Columns and predicate match the G1 design.

---

## 7. Direct database duplicate-insert test

Isolated fixture (`g1rehearse_*` org/store/warehouse/SKU), not client inventory:

1. Inserted first `OPENING_STOCK` + matching balance via Prisma against **local** URL.  
2. Second `stockMovement.create` with same warehouse/SKU + `OPENING_STOCK` → **rejected**.  
3. Opening count remained **1**; on-hand remained **5** (first quantity).  
4. Fixture fully cleaned up afterward.

**Live Prisma error metadata (actual):**

```json
{
  "modelName": "StockMovement",
  "target": ["warehouseId", "skuId"]
}
```

- `code`: `P2002`  
- Index name **`StockMovement_opening_stock_warehouse_sku_key` does not appear** in `meta.target`, `meta.constraint`, or `message`.

---

## 8. Application duplicate-opening test and matcher gap

Against local Docker (`DATABASE_URL` forced before importing app modules):

| Step | Result |
|---|---|
| First `initializeOpeningStock` | `ok: true`, quantityAfter `11` |
| Second `initializeOpeningStock` | `ok: false`, `status: 409`, `code: OPENING_ALREADY_SET` |
| Opening count / on-hand | `1` / `11` |
| Cleanup | Isolated records removed |

This success path uses the **application assert under the balance lock**, not the unique-index catcher.

**Matcher evaluation against live P2002 meta:**

| Matcher | G1 unique violation | Unrelated Sku/Product unique |
|---|---|---|
| Current `isOpeningStockUniqueViolation` (index-name only) | **`false` (MISS)** | `false` (correct) |
| Proposed scoped fix: index-name **or** (`modelName==='StockMovement'` && `target` is exactly `{warehouseId,skuId}`) | `true` | `false` (correct) |

**Follow-up required (separate authorization — not implemented here):** update `isOpeningStockUniqueViolation` to recognize the live Prisma metadata shape without mapping all `P2002` errors. Do not broaden to every unique violation.

Until that fix, belt-and-suspenders DB rejection still works; concurrent app losers still get `OPENING_ALREADY_SET` from the post-lock assert. Only the **unique-index → domain error** translation path is incomplete.

---

## 9. Regression test results

Command (local URL forced for process):

```text
DATABASE_URL='postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public' \
  npx vitest run \
  server/inventory/opening-stock-exclusivity.test.ts \
  server/inventory/opening-stock-exclusivity.postgres.test.ts \
  server/inventory/apply-stock-change.test.ts \
  server/inventory/inventory-commands.integration.test.ts \
  server/inventory/inventory-import-service.test.ts
```

| Result | Detail |
|---|---|
| **Passed** | 5 files, **44** tests (unit + PG concurrent absent/zero-balance + import opening surface) |
| Unrelated failures | None in this set |

---

## 10. Cleanup performed

- Rehearsal fixtures `g1rehearse_*` / `g1meta_*` / `g1app_*`: stock movements, balances, PSC, SKU, product, warehouse, store, org, user deleted.  
- No historical client inventory modified.  
- No remediations of opening duplicates (none existed).

---

## 11. Limitations / outstanding issues

1. **`isOpeningStockUniqueViolation` does not match live Prisma P2002 meta** (fields-only `target`, no index name) — **follow-up code change required** under separate authorization.  
2. **`npm run db:migrate:deploy` is unsafe in this repo as configured** — defaults to Neon via `.env`. Local apply used Docker `psql` + `_prisma_migrations` insert. Document for future ops.  
3. Service catalogue migration remains pending locally and was intentionally not applied.  
4. Neon / remote environments were not migrated.

---

## Final status

### `PASS WITH LIMITATIONS — FOLLOW-UP REQUIRED`

**Passed:** Local Docker identity verified; zero duplicates; G1 SQL applied; index valid; DB rejects second opening; app sequential duplicate returns `OPENING_ALREADY_SET`; G1 regression tests green on local.

**Limitation requiring follow-up:** Domain mapping of unique-index collisions must be corrected for Prisma’s actual `meta.target: ["warehouseId","skuId"]` shape before relying on the DB-error translation path.

**Not authorized / not done:** production/staging migrate; G23/G24/G5/G26; code fix for matcher; commit/push.

Await product-owner review before further inventory reliability work or the matcher correction.
