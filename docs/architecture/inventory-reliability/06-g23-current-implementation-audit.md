# G23 — Current Inventory Import Implementation Audit

| Field | Value |
|---|---|
| **Date** | 2026-11-08 (updated after G23 implementation) |
| **Baseline (pre-G23)** | `main` @ `4cb0261966b2560098bbf8909fd1a6dae22c799b` |
| **Mode** | Historical audit + post-implementation notes |
| **Related** | `07-…-specification.md`, `08-…-decision-brief.md`, `09-…-completion-report.md` |

---

## 1. Scope and evidence standard

Originally re-inspected the live inventory import path before G23. Prior audit claims below are the **pre-G23 observed behaviour**.

**Post-G23:** Durable batches, submission keys, atomic row posting, and resume APIs are implemented in application code + an **authored** migration. The migration has **not** been applied to any database under the G23 implementation authorization.

**Primary evidence (pre-G23):**  
`server/inventory/inventory-import-service.ts`, `lib/inventory/import-columns.ts`, `app/api/inventory/import/**`, `lib/inventory/inventory-import-client.ts`, `components/inventory/import/**`, `server/inventory/inventory-commands.ts`, `server/inventory/apply-stock-change.ts`, `prisma/schema.prisma` (no Inventory Import Batch model at audit time).

Setup Agent uses `initializeOpeningStock` for opening rows (`record_opening_stock`) — **not** `commitInventoryImport`. Out of G23 import-commit scope unless separately expanded.

---

## 2. Architecture map (pre-G23)

| Layer | Path | Role |
|---|---|---|
| UI | `useInventoryImportFlow.ts` → upload → map → preview → commit | Client-only state; no durable batch ID |
| Client | `lib/inventory/inventory-import-client.ts` | `POST` preview / commit |
| API | `GET/POST /api/inventory/import`, `POST …/preview` | Session + `stock.write` via service |
| Service | `previewInventoryImport`, `commitInventoryImport` | Normalize CSV; commit loops commands |
| Stock | `initializeOpeningStock` / `receiveStock` | **Each call opens its own** `$transaction` |
| Engine | `applyStockChange` / `receiveStockInTx` | Accept `tx`; import did not pass an outer tx |
| Persistence of “batch” | None | Ephemeral `batchId` string stamped on movements only |

`CatalogueImportMappingProfile` stores **catalogue** CSV column maps — not inventory import batches.

---

## 3. Lifecycle (pre-G23 actual)

```text
[Upload file / paste CSV]
        │
        ▼
 POST /api/inventory/import/preview
   • authorize stock.write
   • parse CSV, suggest/apply mapping
   • normalize rows (in-memory)
   • return headers, sampleRows, warnings, duplicateKeys, csvText
   • NO DB write of batch/rows
        │
        ▼
 Client holds csvText + mapping + defaultMode in React state
 (lost on refresh / new panel open — reset() clears)
        │
        ▼
 POST /api/inventory/import (commit)
   • re-parse + re-normalize from submitted csvText
   • reject if in-file duplicate warehouse+sku (422)
   • batchId = createBatchId()  // NEW every commit
   • for each row (sequential):
        resolve warehouse/SKU in store org
        initializeOpeningStock OR receiveStock
          → each = own prisma.$transaction
          → movement referenceType=inventory_import, referenceId=batchId
   • return report { batchId, results[] }  // HTTP only
        │
        ▼
 UI shows summary string; reset(); no resume API
```

### Answers to required lifecycle questions (pre-G23)

| # | Question | Finding |
|---|---|---|
| 1 | File/payload identity | **None durable.** Identity is the POST body (`csvText` + mapping + storeId + defaultMode). |
| 2 | Preview persistence | **No.** Preview is compute-only. |
| 3 | When batch ID generated | **At commit start** (`createBatchId()` ≈ `invimp_<time>_<rand>`). |
| 4 | Survives refresh/retry | **No.** New commit → new `batchId`. Client does not send/reuse an ID. |
| 5–6 | Payload storage | **Not stored.** Only movement notes + `referenceType`/`referenceId`. |
| 7 | Row identity in batch | Source CSV row number in the HTTP report only. |
| 8 | Validation errors persisted | **No** — returned in report / preview warnings only. |
| 9 | Successful rows recorded | Via `StockMovement` only; no import-row table. |
| 10 | Partial resume | **No.** |
| 11 | Timeout after some rows | Those movements stay; retry with same UI state re-posts if user clicks Import again with new batchId. |
| 12 | Same commit twice | Second request generates a **new** batchId and posts again (receipt risk). |
| 13 | Concurrent same logical batch | No shared identity — both can post. |
| 14 | Re-upload same file | Always a new ephemeral commit. |
| 15 | Intentional identical receipt | Allowed by accident of (14); no warning. |

---

## 4. Confirmed risks (pre-G23) — reconfirmed at audit time

| Risk | Status |
|---|---|
| Receipt replay on retry / re-upload | **Confirmed** |
| Ephemeral batchId | **Confirmed** |
| No row-level POSTED evidence | **Confirmed** |
| Stock txn ≠ import outcome txn | **Confirmed** (separate per-command transactions) |
| Opening partially protected by G1 | **Confirmed** (G1 shipped) |
| Partial success without resume | **Confirmed** |

---

## 5. Post-G23 implementation notes (as of completion report)

| Area | Implemented behaviour |
|---|---|
| Durable models | `InventoryImportBatch`, `InventoryImportRow` + enums (schema + migration authored) |
| Submission key | Client generates + retains; unique per `storeId` |
| Fingerprint | SHA-256 of canonical normalized payload (`lib/inventory/import-fingerprint.ts`) |
| Atomic row post | One txn: lock row → stock InTx → `POSTED` + `movementId` |
| Engine reuse | `initializeOpeningStockInTx`, `receiveStockInTx`, `assertStockInAllowed`, `applyStockChange(tx)` |
| Duplicate content | WARN + ALLOW (advisory `duplicateContentWarning`) |
| G1 | Opening conflict → `FAILED_BUSINESS` / `OPENING_ALREADY_SET` |
| Retention | `payloadExpiresAt` = createdAt + 30 days; lazy expiry purges payload JSON, keeps outcomes |
| Migration apply | **Not applied** (awaiting separate authorization) |

See `09-g23-implementation-completion-report.md` for file list, tests, and limitations.

---

## 6. Assumptions vs confirmed

| Claim | Classification |
|---|---|
| Pre-G23 ephemeral batchId / receipt replay | **Confirmed** (source) |
| G1 protects opening uniqueness | **Confirmed** (code + local Docker rehearsal docs) |
| G23 operational on a live DB | **Not claimed** until migration is applied |
