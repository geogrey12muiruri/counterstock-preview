# 06 — Phase 1 Implementation Report

Onboarding → initial stock import: warehouse defaults, defaultMode fix, and import prerequisites guidance.

| Field | Value |
|---|---|
| **Date** | 2026-11-09 |
| **Branch / commit** | `main` / `4cb0261966b2560098bbf8909fd1a6dae22c799b` |
| **Status** | **IMPLEMENTATION COMPLETE — READY FOR PRODUCT OWNER REVIEW** |
| **Migrations** | None authored or applied in this phase |
| **Commits / deploy** | None (not authorized) |

---

## 1. Working-tree state

### Before this phase

Dirty tree from prior inventory reliability + onboarding work (~95–100 paths), including G23 batch APIs, onboarding stock step, and audit docs `01`–`05`.

### After this phase

Same preserved dirty/untracked work, **plus** Phase 1 edits to import normalize/service/UI/tests and this report (`06`). No reset/stash/clean. No unrelated architecture modules rewritten.

---

## 2. Files changed (Phase 1 scope)

| Path | Change |
|---|---|
| `lib/inventory/import-columns.ts` | Effective mode + warehouse default options; warehouse optional when default exists |
| `lib/inventory/import-columns.test.ts` | Mode + warehouse default unit coverage |
| `lib/inventory/inventory-import-client.ts` | `defaultWarehouseId` + `warehouseContext` on preview |
| `server/inventory/inventory-import-service.ts` | `resolveImportWarehouseContext`; preview/commit use shared normalize options |
| `server/inventory/inventory-import-service.test.ts` | Single-WH commit, multi-WH require map, bad preferred id, preview mode/WH |
| `app/api/inventory/import/preview/route.ts` | Pass `defaultWarehouseId` |
| `app/api/inventory/import/route.ts` | Pass `defaultWarehouseId` |
| `components/inventory/import/useInventoryImportFlow.ts` | Destination state; pass defaults to preview/commit |
| `components/inventory/import/ImportUploadStep.tsx` | Prerequisites copy + destination UI |
| `components/inventory/import/ImportMappingStep.tsx` | Warehouse required only when needed |
| `components/inventory/import/ImportPreviewStep.tsx` | Show default destination in preview meta |
| `components/inventory/InventoryImportPanel.tsx` | Warehouses prop; clearer panel description |
| `components/inventory/InventoryTable.tsx` | Pass warehouses into import panel |
| `docs/architecture/onboarding-inventory-journey/06-phase1-implementation-report.md` | This report |

Pre-existing related work (not introduced solely by this phase, preserved): G23 batches UI/API, `ImportResultsStep`, onboarding stock interstitial, fingerprint helpers.

---

## 3. Behaviour before implementation

1. Warehouse column always required for mapping, even with a single Main warehouse from onboarding.  
2. UI “Default mode” did not apply when Mode column was absent — normalize hard-coded `"opening"`, so `r.mode ?? defaultMode` never saw `undefined`.  
3. Panel copy understated that stock import is not catalogue import.  
4. Onboarding → `?import=1` opened the panel without surfacing a verified destination.

---

## 4. Behaviour implemented

### A. Warehouse context / defaults

- Server loads **active** warehouses for the store (`resolveImportWarehouseContext`).  
- **Exactly one** active warehouse → auto default (name used as fill text; id for UI).  
- Optional client `defaultWarehouseId` verified (must be active + this store); invalid → **400**.  
- **Multiple** warehouses → no silent default; user must pick a destination **or** map a warehouse column.  
- Explicit non-empty spreadsheet warehouse cells **always win** over the default.  
- Blank mapped warehouse cells fall back to the verified default when present.  
- Inactive / foreign warehouses still fail at row resolve (`WAREHOUSE_NOT_FOUND` / inactive), unchanged.  
- No new DB fields; uses existing `Warehouse` rows created with the store (`Main warehouse`).

### B. Default stock mode

Authoritative resolution in `normalizeInventoryCsvRows` (preview **and** commit):

| Situation | Effective mode |
|---|---|
| No Mode column | Selected `defaultMode` |
| Mode cell blank | Selected `defaultMode` |
| `opening` / `open` | opening |
| `receipt` / `receive` | receipt |
| Other values | Row warning; skipped (not coerced) |

Post-normalize `?? defaultMode` redundancy removed; sample rows already carry effective mode. Opening still uses G1; receipt still requires prior opening via existing commands.

### C. User guidance

Upload step states:

- Products must already exist; match by SKU.  
- Name / price / category columns are not processed.  
- Opening vs Receipt meaning and “opening once” rule.  
- Stock destination shown (single WH label or multi-WH select).

Mapping step clarifies catalogue columns are unused for stock import.

### D. Onboarding → import transition

- Inventory page still opens import via `?import=1` / Import CTA.  
- Panel receives store warehouses; single active WH preselected.  
- No onboarding completion policy change.

---

## 5. Warehouse-context resolution design

```text
preferredId (optional, client)
    → must match active warehouse in store, else 400
else if count(active WH in store) == 1
    → that warehouse
else
    → no default (warehouse column or explicit pick required)

Fill text = warehouse.name (resolveRowRefs still matches name or code)
```

Row warehouse text: `explicitCell || defaultWarehouseText`.

---

## 6. Effective stock-mode resolution design

```text
defaultMode ∈ { opening, receipt }  // request body / UI

if Mode column unmapped:
  mode = defaultMode
else:
  raw = trim(lower(cell))
  if raw == "" → defaultMode
  else if opening|open → opening
  else if receipt|receive → receipt
  else → warn + skip row
```

Identical path for preview and commit.

---

## 7. User-facing guidance changes

- Panel description rewritten for stock-only import.  
- Prerequisites callout on upload.  
- Destination control + help text.  
- Mapping copy when warehouse optional.  
- Preview shows default destination name when present.

---

## 8. Tests run and results

```text
npx vitest run \
  lib/inventory/import-columns.test.ts \
  server/inventory/inventory-import-service.test.ts \
  lib/inventory/import-fingerprint.test.ts \
  server/inventory/opening-stock-exclusivity.test.ts
```

**Result: 4 files, 41 tests, all passed.**

Covered among others:

- Single-WH auto default; no warehouse column commit.  
- Multi-WH without destination → 400.  
- Invalid `defaultWarehouseId` → 400.  
- defaultMode without Mode column (preview + normalize).  
- Blank / explicit / invalid mode cells.  
- Explicit warehouse not overridden by default.  
- G1 unit exclusivity suite still green.  
- G23 fingerprint helpers still green.

Not run in this phase: full Postgres G23 concurrency suite (migration/env dependent); browser E2E.

---

## 9. Regression risks and limitations

| Risk / limit | Notes |
|---|---|
| Integer-only CSV quantities | **Unchanged** (deferred D-ONB-4). Measured decimals still rejected at normalize. |
| Preview still does not resolve SKU/WH in DB | Deferred D-ONB-5. Commit still authoritative for UNKNOWN SKU. |
| G23 resume UI | Deferred D-ONB-6. In-panel retry key retained; no batch list. |
| Multi-WH without pick and without column | Correctly blocks; user must choose destination. |
| Default fill uses **name** | Rows filled as `Main warehouse`; code match still works if user types codes explicitly. |
| Theme | Untouched (dark retained). |

---

## 10. Deferred findings (unchanged / out of scope)

- Catalogue-first Milestone A (D-ONB-2).  
- Till ready warnings (D-ONB-3).  
- Measured quantity import (D-ONB-4).  
- Preview ref resolution (D-ONB-5).  
- G23 batch resume UI (D-ONB-6).  
- G23 migrate to non-local envs (D-ONB-7).  
- Durable stock-skip preference (D-ONB-8).  
- Full onboarding redesign / catalogue import feature.

---

## 11. Remaining Product Owner decisions

Phase 1 implements **D-ONB-1 (Option A)** in spirit (single-WH default; multi-WH explicit). No further PO decision required to ship this phase.

Still open for later phases: D-ONB-2…8 as listed in `04-product-owner-decision-register.md`.

---

## 12. Completion criteria checklist

| Criterion | Met |
|---|---|
| Single-WH default destination | Yes |
| Multi-WH remains explicit | Yes |
| Warehouse column not required when valid single default | Yes |
| Explicit row warehouse respected | Yes |
| defaultMode consistent preview/commit | Yes |
| Prerequisites communicated | Yes |
| G1 / G23 policies preserved | Yes (unit evidence; no G1 weaken) |
| Relevant regression tests pass | Yes (41) |
| No unrelated architecture disturbance | Yes |

---

## Final status

**IMPLEMENTATION COMPLETE — READY FOR PRODUCT OWNER REVIEW**

Stop here. No next phase, migrate, commit, or deploy without separate authorization.
