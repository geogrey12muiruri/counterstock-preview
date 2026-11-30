# G1 Prisma Unique-Violation Mapping Correction

| Field | Value |
|---|---|
| **Date** | 2026-11-08 |
| **Authorization** | Narrowly scoped application matcher + tests; local DB read-only |
| **Prisma** | `@prisma/client` / `prisma` `^6.19.0` |
| **Final status** | `PASS — G1 ERROR MAPPING CORRECTED AND VERIFIED` |

---

## 1. Branch, HEAD, working-tree state

| | Initial / Final |
|---|---|
| Branch | `main` |
| HEAD | `4cb0261966b2560098bbf8909fd1a6dae22c799b` (unchanged) |
| Working tree | Pre-existing dirty/untracked work preserved. G1 matcher/tests updated; this report added. No migration, schema, or DB writes. |

---

## 2. Files changed

| File | Reason |
|---|---|
| `server/inventory/opening-stock-exclusivity.ts` | Recognize verified Prisma P2002 fields-only meta for G1; keep index-name matching |
| `server/inventory/opening-stock-exclusivity.test.ts` | Regression matrix for match / non-match cases |
| `server/inventory/inventory-commands.integration.test.ts` | Caller maps rehearsal-shaped P2002 → `OPENING_ALREADY_SET`; unrelated P2002 still thrown |
| `docs/architecture/inventory-reliability/05-g1-prisma-error-mapping-correction.md` | This report |

---

## 3. Previous vs corrected matcher behavior

### Previous

Matched only when the G1 index name `StockMovement_opening_stock_warehouse_sku_key` appeared in `meta.constraint`, `meta.target`, or `message`.

### Corrected

Still matches index-name evidence **or** the rehearsal-verified shape:

1. `code === "P2002"`
2. `meta.modelName === "StockMovement"`
3. `meta.target` is an array whose **set** of string fields is exactly `{ warehouseId, skuId }` (order-independent; length must be 2; no extras; all items strings)

Defensive against missing/malformed meta. Does **not** map all P2002, other models, partial targets, or expanded targets.

---

## 4. Actual Prisma metadata shape covered

Observed in local rehearsal (`04-g1-local-migration-rehearsal.md`) and used as the primary fields-only fixture:

```ts
{
  code: "P2002",
  meta: {
    modelName: "StockMovement",
    target: ["warehouseId", "skuId"]  // order may vary
  }
}
```

Index name is typically **absent** from Prisma 6.x metadata for this partial unique index.

---

## 5. Regression tests and results

Command (local Docker URL forced for PG tests):

```text
DATABASE_URL='postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public' \
  npx vitest run \
  server/inventory/opening-stock-exclusivity.test.ts \
  server/inventory/opening-stock-exclusivity.postgres.test.ts \
  server/inventory/apply-stock-change.test.ts \
  server/inventory/inventory-commands.integration.test.ts
```

| Suite | Result |
|---|---|
| `opening-stock-exclusivity.test.ts` | **12 passed** (fields-only, order, partial, extra fields, wrong model, unrelated, non-P2002, malformed, index-name paths) |
| `opening-stock-exclusivity.postgres.test.ts` | **3 passed** |
| `apply-stock-change.test.ts` | **10 passed** |
| `inventory-commands.integration.test.ts` | **22 passed** (includes rehearsal-shaped P2002 → `OPENING_ALREADY_SET` and unrelated P2002 not mapped) |
| **Total** | **47 passed** |

TypeScript: not re-run project-wide; focused suites green. No new failures in this set.

---

## 6. Unrelated P2002 remain unmapped

Confirmed by tests:

- `Sku` / `Product` with `["organizationId","code"]` → matcher `false`; `initializeOpeningStock` rethrows P2002.
- `Product` with `["warehouseId","skuId"]` → matcher `false` (wrong model).
- Non-P2002 with G1-looking meta → `false`.

---

## 7. Local migration-history inspection (read-only)

Queried Docker `bkg-stock-postgres` / database `bkg_stock` only (no migrate commands; no Neon).

| Check | Result |
|---|---|
| `migration_name` | `20261107160000_g1_opening_stock_exclusivity` |
| `checksum` | `a7a3b8b33c8eee0398cc306a522059a4bb7ed8ba3da0e44eaacb832578508f79` |
| Matches current migration file SHA-256 | **Yes** |
| `finished_at` populated | **Yes** |
| `rolled_back_at` null | **Yes** |
| `applied_steps_count` | `1` |
| Duplicate history rows | **None** (`row_count = 1`) |

### Why Prisma CLI defaults to Neon

`prisma/schema.prisma` datasource uses `url = env("DATABASE_URL")`. The project `.env` sets `DATABASE_URL` to the Neon host (`neondb` / `eu-central-1.aws.neon.tech`). Prisma CLI loads `.env` on invoke (`Environment variables loaded from .env`). In this environment, `npx prisma migrate status` resolved to Neon even when a shell `DATABASE_URL` override was attempted during the earlier rehearsal. Local work therefore used explicit Docker/`DATABASE_URL=…localhost:5435…` for app/tests, and **did not** run `migrate deploy` against Neon.

`prisma migrate status` against local was **not** invoked in this task (CLI risk of remote datasource). History was verified with `docker exec … psql` read-only SELECTs only.

---

## 8. Limitations

- Matcher still depends on Prisma continuing to report either the index name or exactly `{warehouseId,skuId}` on `StockMovement`. If Prisma changes metadata again, re-verify.
- No end-to-end live unique-collision → API call was re-run in this task (unit/integration cover the translation; prior rehearsal proved DB rejection).
- G23/G24/G5/G26 untouched.

---

## Final status

### `PASS — G1 ERROR MAPPING CORRECTED AND VERIFIED`

Await product-owner review before further inventory reliability work.
