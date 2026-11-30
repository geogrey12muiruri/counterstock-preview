# G23 — Inventory Import Reliability Implementation Specification

| Field | Value |
|---|---|
| **Date** | 2026-11-08 |
| **Status** | IMPLEMENTED IN CODE — migration authored, **not applied** |
| **Direction** | Durable batch identity + payload fingerprint + atomic row post/outcome + replay protection + resumability |
| **PO decisions** | D-G23-1…5 final (see `08-…-decision-brief.md`) |
| **Depends on** | G1 opening exclusivity (preserved) |

This document is the living specification. Sections mark **Shipped (pre-G23)**, **Implemented (G23 code)**, and **Pending DB migrate**.

---

## 1. Goals

1. Retry of the **same logical import batch** must not create a second stock movement for an already-posted row.  
2. Stock movement + row `POSTED` evidence commit **atomically**.  
3. Partial success allowed; resume posts only eligible rows; batch stays `PARTIAL` while unresolved rows remain.  
4. Concurrent commits of the same batch must not double-post a row.  
5. A **new** batch with identical content is allowed with a warning (D-G23-1).  
6. Opening imports compatible with G1 (`OPENING_ALREADY_SET` → `FAILED_BUSINESS`).  
7. Reuse `applyStockChange` / stock commands — no parallel mutation engine.

---

## 2. Architecture (implemented)

```text
[Preview] POST /api/inventory/import/preview
   → ephemeral normalize (unchanged) — no durable batch

[Commit] POST /api/inventory/import
   body: csvText, storeId, mapping, defaultMode, submissionKey
   → fingerprint canonical payload
   → find-or-create InventoryImportBatch by (storeId, submissionKey)
      • same key + same fingerprint → resume existing
      • same key + different fingerprint → 409 IMPORT_FINGERPRINT_CONFLICT
      • new key → new batch (even if fingerprint matches prior)
   → create InventoryImportRow rows (PENDING or INVALID)
   → process eligible rows (PENDING / FAILED_RETRYABLE):
        BEGIN txn
          verify batch fingerprint / not expired
          lock ImportRow FOR UPDATE
          if POSTED → no-op
          else stock InTx + set POSTED + movementId
        COMMIT
   → recalculate batch status
   → return durable report (+ optional duplicateContentWarning)

[Resume] POST /api/inventory/import/batches/:batchId/commit
[Status] GET  /api/inventory/import/batches/:batchId?storeId=
```

---

## 3. Batch identity and fingerprint (implemented)

| Property | Implementation |
|---|---|
| Batch ID | Server `cuid` on `InventoryImportBatch.id` |
| Submission key | Client-generated; unique `@@unique([storeId, submissionKey])` |
| Create timing | First commit (D-G23-4), not preview |
| Fingerprint | SHA-256 hex of stable JSON over `{ storeId, defaultMode, mapping, rows[] }` with normalized warehouse/sku, fixed quantity decimals, ordered by source row |
| Module | `lib/inventory/import-fingerprint.ts` |
| Duplicate warning | Same org+store+fingerprint, different batch → advisory warning, not a block |

Raw-file hashing is not used. Normalized payload fingerprint is authoritative.

---

## 4. State machines (implemented)

### Batch

`STAGED` → `PROCESSING` → `PARTIAL` | `COMPLETED` | `EXPIRED`

- `COMPLETED`: every row is `POSTED` | `INVALID` | `FAILED_BUSINESS`
- `PARTIAL`: ≥1 non-terminal row remains (`PENDING` / `FAILED_RETRYABLE`), typically after some `POSTED`
- `EXPIRED`: unfinished payload past `payloadExpiresAt`; payload JSON purged; posted evidence retained

`PROCESSING` is transient; end of commit always recalculates from durable row statuses (crash recovery).

### Row

`PENDING` | `INVALID` | `POSTED` | `FAILED_RETRYABLE` | `FAILED_BUSINESS`

- No persisted `POSTING` state — `FOR UPDATE` + unique `(batchId, rowKey)` + unique `movementId`
- `POSTED` terminal; carries `movementId`
- G1 conflict → `FAILED_BUSINESS` / `OPENING_ALREADY_SET` (D-G23-3)

---

## 5. Atomic row transaction (implemented)

```text
BEGIN
  load batch; verify fingerprint; reject if EXPIRED
  SELECT ImportRow … FOR UPDATE
  if POSTED / INVALID / FAILED_BUSINESS → return
  opening: initializeOpeningStockInTx(tx, …)
  receipt: assertStockInAllowed + receiveStockInTx(tx, …)
  UPDATE row SET status=POSTED, movementId=…
COMMIT
```

Engine change (smallest): `initializeOpeningStockInTx` + exported `assertStockInAllowed`; public `initializeOpeningStock` wraps the InTx helper.

---

## 6. Retention (D-G23-5)

- `payloadExpiresAt = createdAt + 30 days` (UTC day arithmetic)
- On access/commit: if expired and unresolved rows remain → status `EXPIRED`, set `payloadPurgedAt`, null `canonicalPayloadJson`
- Posted rows / `StockMovement` / batch identity retained
- No destructive cron introduced (none existed); expiry is **lazy on access**

---

## 7. API / UI (implemented)

| Surface | Change |
|---|---|
| `POST /api/inventory/import` | Requires `submissionKey` |
| `GET …/batches/:id` | Durable report |
| `POST …/batches/:id/commit` | Resume |
| Client | Generates/retains submission key; results step; duplicate warning; resume CTA |

---

## 8. Schema / migration

- Migration: `prisma/migrations/20261108180000_g23_inventory_import_batches/`
- **Do not apply** until separately authorized
- Historical `referenceType=inventory_import` movements are not backfilled

---

## 9. Tests

| Suite | Role |
|---|---|
| `lib/inventory/import-fingerprint.test.ts` | Canonicalization / expiry math |
| `server/inventory/inventory-import-service.test.ts` | Validation, conflict, INVALID path (mocked) |
| `server/inventory/inventory-import-g23.postgres.test.ts` | Replay, concurrency, G1, cross-store — **skips until migration applied** |

---

## 10. Remaining after migrate authorization

1. Apply G23 migration to target environments.  
2. Re-run Postgres G23 suite against applied schema.  
3. Optional operator runbook for expired-batch UX.
