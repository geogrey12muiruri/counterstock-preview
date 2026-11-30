# G23 — Implementation Completion Report

| Field | Value |
|---|---|
| **Date** | 2026-11-08 |
| **Status** | `IMPLEMENTATION COMPLETE WITH LIMITATIONS — REVIEW REQUIRED` |
| **Limitation** | Migration authored but **not applied** to any database; Postgres concurrency suite skips until migrate is authorized |
| **HEAD (unchanged)** | `4cb0261966b2560098bbf8909fd1a6dae22c799b` on `main` |
| **Authorization** | Implement G23; author migration; do not apply migration; do not commit/push |

---

## 1. Branch / working tree

- **Branch:** `main`
- **HEAD:** `4cb0261966b2560098bbf8909fd1a6dae22c799b` (no commit created)
- Pre-existing dirty/untracked work (Service catalogue, Setup Agent, G1, etc.) preserved
- G23 adds further uncommitted schema/service/UI/test/doc changes on top

---

## 2. Files changed (G23)

### Schema / migration
- `prisma/schema.prisma` — `InventoryImportBatch`, `InventoryImportRow`, enums; org/store/user relations
- `prisma/migrations/20261108180000_g23_inventory_import_batches/migration.sql`

### Inventory engine
- `server/inventory/inventory-commands.ts` — `initializeOpeningStockInTx`; export `assertStockInAllowed`; opening wrapper reused by public API
- `server/inventory/inventory-errors.ts` — `IMPORT_BATCH_*` / `IMPORT_FINGERPRINT_CONFLICT` codes

### Import domain
- `server/inventory/inventory-import-service.ts` — durable create/resume/get + atomic row posting
- `lib/inventory/import-fingerprint.ts` — canonicalization + SHA-256 + 30-day expiry helpers
- `lib/inventory/inventory-import-client.ts` — submission key + report types + resume/get clients

### API
- `app/api/inventory/import/route.ts` — requires `submissionKey`
- `app/api/inventory/import/batches/[batchId]/route.ts` — GET status
- `app/api/inventory/import/batches/[batchId]/commit/route.ts` — resume

### UI
- `components/inventory/import/useInventoryImportFlow.ts`
- `components/inventory/import/ImportResultsStep.tsx` (new)
- `components/inventory/import/ImportPhaseIndicator.tsx`
- `components/inventory/import/ImportPreviewStep.tsx`
- `components/inventory/InventoryImportPanel.tsx`

### Tests
- `lib/inventory/import-fingerprint.test.ts`
- `server/inventory/inventory-import-service.test.ts` (rewritten for G23)
- `server/inventory/inventory-import-g23.postgres.test.ts` (skips without migration)

### Docs
- `docs/architecture/inventory-reliability/06-g23-current-implementation-audit.md`
- `docs/architecture/inventory-reliability/07-g23-implementation-specification.md`
- `docs/architecture/inventory-reliability/08-g23-product-owner-decision-brief.md`
- `docs/architecture/inventory-reliability/09-g23-implementation-completion-report.md` (this file)

---

## 3. Batch / row state machines

**Batch:** `STAGED` → `PROCESSING` → `PARTIAL` | `COMPLETED` | `EXPIRED`  
**Row:** `PENDING` | `INVALID` | `POSTED` | `FAILED_RETRYABLE` | `FAILED_BUSINESS`  

`COMPLETED` iff all rows terminal (`POSTED`/`INVALID`/`FAILED_BUSINESS`).  
`PARTIAL` while any `PENDING`/`FAILED_RETRYABLE` remains (D-G23-2).

---

## 4. Submission-key lifecycle

1. UI generates `submissionKey` on first Import click; retains across retries.  
2. New file upload clears the key (new logical submission).  
3. Server unique `(storeId, submissionKey)` converges concurrent creates.  
4. Same key + same fingerprint → resume.  
5. Same key + different fingerprint → `409 IMPORT_FINGERPRINT_CONFLICT`.  
6. Lost HTTP after create: retry with same key recovers the batch.

---

## 5. Fingerprint + duplicate warning

- Canonical payload: storeId, defaultMode, mapping snapshot, ordered normalized rows (warehouse/sku lowercased, quantity to 4dp string, mode, notes|null).  
- Algorithm: SHA-256 over `stableStringify`.  
- Duplicate content (D-G23-1): advisory `duplicateContentWarning` for prior same-store fingerprint; never blocks; never cross-tenant.

---

## 6. Atomic transaction boundary

Per eligible row, one Prisma `$transaction` (20s):

1. Verify batch fingerprint / not expired  
2. `SELECT … FOR UPDATE` on import row  
3. Skip if already terminal/posted  
4. `initializeOpeningStockInTx` or `assertStockInAllowed` + `receiveStockInTx`  
5. Persist `POSTED` + `movementId` + `quantityAfter`  

Failure rolls back stock + row update together.

---

## 7. Database constraints / concurrency

- `@@unique([storeId, submissionKey])`  
- `@@unique([batchId, rowKey])`  
- `movementId` unique nullable  
- Row `FOR UPDATE` serialization  
- G1 partial unique index unchanged for openings  

---

## 8. Receipt + opening / G1

- Receipt replay blocked by row `POSTED` + resume skip.  
- Opening G1 conflict → `FAILED_BUSINESS` / `OPENING_ALREADY_SET` (D-G23-3).  
- Existing G1 unit/integration tests still pass.

---

## 9. API / UI recovery

- Commit requires submission key.  
- Results step shows per-row status; Resume for pending/retryable.  
- Expired unfinished batches explain non-resumable posting; posted stock kept.

---

## 10. Retention / expiry

- 30-day unfinished payload retention from `createdAt`.  
- Lazy expiry on get/commit/resume: purge `canonicalPayloadJson`, status `EXPIRED`.  
- No cron (none present); no movement deletion.

---

## 11. Historical compatibility

- Pre-G23 movements with `referenceType=inventory_import` unchanged.  
- No invented batch/row backfill.

---

## 12. Migration

- Path: `prisma/migrations/20261108180000_g23_inventory_import_batches/migration.sql`  
- Creates enums + tables + FKs + uniques  
- Does not rewrite `StockMovement`  
- **Not applied** (Neon/local/prod untouched by migrate commands)

---

## 13. Test results

### Unit (executed)

```text
npx vitest run lib/inventory/import-fingerprint.test.ts \
  server/inventory/inventory-import-service.test.ts \
  server/inventory/opening-stock-exclusivity.test.ts \
  server/inventory/apply-stock-change.test.ts \
  server/inventory/inventory-commands.test.ts \
  server/inventory/inventory-commands.integration.test.ts
```

- Fingerprint: **5 passed**  
- Import service (mocked): **4 passed**  
- G1 exclusivity unit: **12 passed**  
- applyStockChange: **10 passed**  
- inventory-commands unit + integration: **34 passed**

### Postgres G23 (executed; skipped pending migrate)

```text
npx vitest run server/inventory/inventory-import-g23.postgres.test.ts
```

- Local Docker reachable; relation `InventoryImportBatch` missing  
- **7 skipped** with reason: G23 migration not applied  
- This is expected under current authorization

---

## 14. TypeScript / lint

- G23 sources typecheck clean under `tsc`  
- Pre-existing unrelated error remains: `server/catalogue/catalogue-isolation.test.ts` missing `activate` (out of G23 scope)  
- Lint not run as a full-repo gate in this task

---

## 15. Deviations / limitations

1. **Migration not applied** — G23 not operational on any DB until separately authorized migrate + Postgres retest.  
2. No dismiss workflow for `FAILED_BUSINESS` (terminal → `COMPLETED` once all rows terminal).  
3. Expiry is lazy-on-access, not a scheduled job (aligned with absent cleanup infra).  
4. Preview remains ephemeral (per D-G23-4).  
5. `PROCESSING` can briefly appear mid-request; recovery always recalculates from rows.

---

## 16. PO next steps

1. Review this report + UI/API behaviour in code review.  
2. Authorize migration apply per environment.  
3. Re-run `inventory-import-g23.postgres.test.ts` after migrate.  
4. Only then treat G23 as operational in that environment.
