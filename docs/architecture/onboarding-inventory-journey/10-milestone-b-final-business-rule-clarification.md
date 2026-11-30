# 10 — Milestone B Final Business-Rule Clarification

| Field | Value |
|---|---|
| **Date** | 2026-11-09 |
| **Branch / commit** | `main` / `4cb0261966b2560098bbf8909fd1a6dae22c799b` |
| **Method** | Read-only source inspection (no code, schema, migration, or DB changes) |
| **Remote / Neon access** | **None** |
| **Working tree** | Preserved dirty; this file added under `docs/architecture/onboarding-inventory-journey/` |
| **Scope** | (1) `COMPLETED` batches with failed rows · (2) Direct-opening `referenceType` predicate |

Prior: `09-milestone-b-readiness-correction-report.md`.

---

## 1. COMPLETED batches containing failed rows

### 1.1 What precisely causes a batch to become `COMPLETED`?

Authoritative derivation: `deriveBatchStatus` in  
`server/inventory/inventory-import-service.ts`.

```text
TERMINAL_ROW_STATUSES = POSTED | INVALID | FAILED_BUSINESS
RETRYABLE_ROW_STATUSES = PENDING | FAILED_RETRYABLE

deriveBatchStatus(rows):
  if rows.length === 0           → COMPLETED
  if every row is TERMINAL       → COMPLETED
  else if any POSTED             → PARTIAL
  else if any status ≠ PENDING   → PARTIAL
  else                           → STAGED
```

Applied after each processing pass via `recalculateBatchStatus` (same file), which writes `status` and sets `completedAt` when the derived status is `COMPLETED`.

Transient batch status `PROCESSING` is set at the start of `processEligibleRows`, then overwritten by `recalculateBatchStatus` when the pass finishes.

Secondary path: `applyExpiryIfNeeded` — if a non-completed batch has **no** retryable rows and **all** rows are already terminal, it finalizes `status: COMPLETED` without purging (status lag repair). Unfinished batches with unresolved rows become `EXPIRED` instead.

### 1.2 Can a batch reach `COMPLETED` while containing `FAILED_BUSINESS` rows?

**Yes.** `FAILED_BUSINESS` is terminal. A mix such as `{POSTED, FAILED_BUSINESS}` or `{FAILED_BUSINESS}` alone yields `COMPLETED`.

Evidence:

| Source | Evidence |
|---|---|
| `TERMINAL_ROW_STATUSES` | Includes `FAILED_BUSINESS` |
| PG test `opening already set becomes FAILED_BUSINESS with OPENING_ALREADY_SET` | `server/inventory/inventory-import-g23.postgres.test.ts` — expects row `FAILED_BUSINESS` **and** `batchStatus === "COMPLETED"` when the sole row cannot post (G1 already set) |
| PG test `partial success stays PARTIAL and resume posts remaining rows` | Comment: “Invalid rows are terminal → batch COMPLETED (Decision 2: all terminal)”; allows `PARTIAL` or `COMPLETED` after first commit when one row posts and one is invalid |

### 1.3 Are all rows terminal when the batch becomes `COMPLETED`?

**Yes**, by construction of `deriveBatchStatus` (non-empty case): every row must be in `POSTED | INVALID | FAILED_BUSINESS`.

Empty-row batch: also `COMPLETED` (no rows to be non-terminal). Milestone B still requires a qualifying **posted opening** row, so an empty `COMPLETED` batch cannot satisfy readiness.

### 1.4 Can any rows remain pending or retryable in a `COMPLETED` batch?

**No**, under the current state machine. `PENDING` and `FAILED_RETRYABLE` are explicitly **not** terminal; any such row forces `PARTIAL` (or `STAGED` if all still `PENDING`).

Resume/reprocess only selects `status in RETRYABLE_ROW_STATUSES` (`processEligibleRows`). Terminal failures are not auto-retried in-batch (audit `01-current-implementation-audit.md` G.5; Decision D-G23-2).

### 1.5 Does the import UI distinguish completed processing from all rows successfully imported?

**Yes.** It does **not** treat `COMPLETED` as “all rows imported successfully.”

| Surface | Behaviour |
|---|---|
| `ImportResultsStep` (`components/inventory/import/ImportResultsStep.tsx`) | Shows `batchStatus` plus **`succeeded` posted · `failed` failed · `pending` pending**; per-row labels include **“Business failure”**, “Invalid”, “Posted”, etc.; failed rows show error/`code`, not movement ids |
| `summarizeReport` (`useInventoryImportFlow.ts`) | `"Import {batchStatus}: {succeeded} posted, {failed} failed, {pending} pending"` |
| Report builder (`buildReport` in import service) | `succeeded` = `ok` rows; `pending` = retryable statuses; `failed` = remainder (includes `FAILED_BUSINESS` / `INVALID`) |

So a `COMPLETED` batch with `failed > 0` is visible as completed processing with failures, not as a clean all-posted import.

### 1.6 Alignment with Product Owner intended distinction

PO intended:

> A batch may establish inventory readiness when it has **completed processing**, has **no outstanding rows**, and contains **at least one qualifying posted opening row** in the active Main warehouse. Failed business rows must remain visible and must not be represented as successfully imported.

| PO clause | Current G23 / readiness |
|---|---|
| Completed processing | `batch.status === COMPLETED` |
| No outstanding rows | Guaranteed: no `PENDING` / `FAILED_RETRYABLE` when `COMPLETED` |
| ≥1 qualifying posted Main opening | Enforced by `assessInventoryReadiness` import path (POSTED opening row + movement verify) — not by batch status alone |
| Failed rows visible / not “successfully imported” | UI counts + per-row status; only `POSTED` rows have `ok: true` / movement id |

**Finding:** Existing `COMPLETED` semantics **do** guarantee all rows are terminal (no outstanding work). Using `COMPLETED` + qualifying posted opening for Milestone B is consistent with the PO distinction. No state-machine change is required for this clarification.

**Limitation (documentation only):** `COMPLETED` does **not** mean zero failures. Product copy elsewhere should continue to avoid equating “batch completed” with “every row succeeded.” Readiness correctly keys off posted openings, not `failed === 0`.

---

## 2. Direct opening-stock origin predicate

Milestone B direct path (`server/onboarding/inventory-readiness.ts`):

```text
OPENING_STOCK on active Main for eligible SKU
AND (referenceType IS NULL OR referenceType <> 'inventory_import')
```

Import path separately requires `referenceType = 'inventory_import'` plus COMPLETED batch / POSTED row / movement linkage.

### 2.1 Supported production code paths that create `OPENING_STOCK`

All **application** writes go through `initializeOpeningStock` / `initializeOpeningStockInTx` → `applyStockChange` (`server/inventory/inventory-commands.ts`, `apply-stock-change.ts`).

| Path | File / entry | `referenceType` stamped |
|---|---|---|
| Opening-stock API | `app/api/inventory/opening-stock/route.ts` → `initializeOpeningStock` | Optional body field (`openingStockBodySchema`); omitted → **`null`** |
| Stock the books UI | `components/onboarding/StockTheBooksForm.tsx` → `POST /api/inventory/opening-stock` | Does **not** send `referenceType` → **`null`** |
| Legacy first-product optional opening | `server/onboarding/first-product.ts` | Not passed → **`null`** |
| Setup Agent `record_opening_stock` | `server/setup-agent/action-executor.ts` `runOpeningStock` | Not passed → **`null`** |
| Inventory spreadsheet import | `server/inventory/inventory-import-service.ts` `postOneImportRow` | **Always** `"inventory_import"` + `referenceId = batchId` |

Catalogue product import (`product-import-service.ts`) does **not** create opening stock.

POS / sales / transfers / purchasing **assert or consume** opening existence; they create other movement types (`SALE`, `RECEIPT`, etc.), not `OPENING_STOCK` (e.g. `assertOpeningExists` in `pos-checkout.ts`).

### 2.2 Non-engine / non-production creators

| Path | Stamp | Notes |
|---|---|---|
| Explore seed | `prisma/seed.ts` — raw `stockMovement.create` with `referenceType: "seed"` | Dev/demo data only; not the inventory engine |
| Tests | Various raw creates or `initializeOpeningStock` | Not production |

### 2.3 Does the predicate reliably identify “direct” vs import?

**For excluding inventory import: yes.**

- The **only** production path that stamps `inventory_import` is G23 import posting.
- Every other production path either leaves `referenceType` null or (via API) allows a **non-import** client string — none of the first-party UIs/agents stamp `inventory_import`.

Therefore import-posted openings are **not** misclassified as direct.

### 2.4 Paths that the predicate classifies as “direct” (non-import)

| Origin | Classified as direct? | Risk to Milestone B |
|---|---|---|
| API / Stock the books / first-product / Setup Agent (`null`) | Yes | **Intended** — these are direct openings |
| API with custom `referenceType` (e.g. future integration) ≠ `inventory_import` | Yes | Still a real engine opening; correct for readiness |
| Seed `referenceType: "seed"` | Yes | Explore tenants only; still a real Main opening if seeded that way |
| Client posts `referenceType: "inventory_import"` **without** a real COMPLETED batch/row | **No** (excluded from direct); import path also fails verification | **Under-count** only (store not marked ready) — safe, not a false ready |

### 2.5 Misclassification assessment

| Question | Answer |
|---|---|
| Can import openings be counted as direct? | **No** — import always stamps `inventory_import` |
| Can non-import openings be excluded incorrectly? | Only if a client/agent deliberately stamps `inventory_import` without a verifying batch (under-count) |
| Other automated import-like openings missing the stamp? | **None found** in application code |

**Verdict:** The predicate is **safe** for Milestone B as an “not from inventory import” discriminator. It is slightly broader than “onboarding Stock the books only” (includes Setup Agent, API, seed, optional API references) — that matches “direct / non-import opening via the inventory engine,” not a false import attribution.

**Optional smallest hardening (not implemented; needs separate authorization if desired):**

1. Stop accepting client-supplied `referenceType`/`referenceId` on `POST /api/inventory/opening-stock`, **or** reject `referenceType === "inventory_import"` on that API; and/or  
2. Stamp first-party direct openings with an explicit value (e.g. `onboarding` / `api` / `setup_agent`) and narrow the readiness direct predicate to that allow-list.

Neither is required for correctness of the current import-vs-direct split.

---

## 3. Relevant tests (names)

| Area | Tests |
|---|---|
| COMPLETED + FAILED_BUSINESS | `opening already set becomes FAILED_BUSINESS with OPENING_ALREADY_SET` (G23 PG) |
| Terminal → COMPLETED | `partial success stays PARTIAL and resume posts remaining rows` (G23 PG) |
| Milestone B COMPLETED import / PARTIAL / mixed | `server/onboarding/inventory-readiness.postgres.test.ts` scenarios 10–17; unit file `inventory-readiness.test.ts` |
| G1 unchanged | `opening-stock-exclusivity` unit + PG |

---

## 4. Remaining limitations

1. **`COMPLETED` ≠ all rows succeeded** — product language must keep using posted/failed counts (UI already does).  
2. **No batch status named `FAILED`** — unfinished work is `PARTIAL` / `EXPIRED`; terminal failure rows live inside `COMPLETED` batches.  
3. **Direct predicate is “non-import”**, not a single-origin enum — Setup Agent / API / seed share the direct bucket with onboarding Stock the books.  
4. **API allows arbitrary `referenceType`** on opening-stock — theoretical under-count if forged as `inventory_import`; no over-count path found.  
5. This task made **no** state-machine or readiness code changes.

---

## 5. Conclusion for Product Owner

| Topic | Finding |
|---|---|
| `COMPLETED` + `FAILED_BUSINESS` | Expected and tested; means processing finished with all rows terminal |
| Outstanding rows in `COMPLETED` | Impossible under `deriveBatchStatus` |
| UI honesty | Distinguishes batch completion from per-row success |
| Milestone B use of `COMPLETED` + posted Main opening | Aligns with PO “completed processing, no outstanding rows, ≥1 qualifying posted opening” |
| Direct `referenceType` predicate | Safe to separate inventory import from engine direct openings; optional allow-list hardening is non-blocking |

**No implementation changes in this task. Awaiting Product Owner review.**
