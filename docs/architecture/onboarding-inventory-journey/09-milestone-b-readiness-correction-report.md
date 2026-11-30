# 09 — Milestone B Inventory Readiness Correction

| Field | Value |
|---|---|
| **Date** | 2026-11-09 |
| **Branch / commit (before & after)** | `main` / `4cb0261966b2560098bbf8909fd1a6dae22c799b` (no commit made) |
| **Working tree before** | Dirty: ~57 modified + ~43 untracked (P0/P1 + inventory work preserved) |
| **Working tree after** | Same dirty tree **plus** Milestone B readiness files listed in §3 |
| **Migrations applied** | **None** |
| **Remote / Neon / production DB access** | **None** (Postgres tests forced to local Docker `:5435`) |
| **Final status** | **MILESTONE B CORRECTION COMPLETE — READY FOR PRODUCT OWNER REVIEW** |

Prior: `08-p0-p1-acceptance-verification.md`. UX direction: `onboarding-inventory-ux-redesign.md`.

---

## 1. Repository baseline

| Item | Value |
|---|---|
| Branch | `main` |
| HEAD | `4cb0261966b2560098bbf8909fd1a6dae22c799b` |
| Dirty tree | Preserved; no reset/stash/clean/commit/push/branch switch |
| Local Docker | `bkg-stock-postgres` healthy; `InventoryImportBatch` / `InventoryImportRow` present |

---

## 2. Exact old vs new readiness rules

### Milestone A — workspace access (unchanged)

Organization has ≥1 store and ≥1 **active** product **enabled** for a store → `OnboardingState.kind === "complete"`.  
Login / workspace entry does **not** require openings. Skip cookie irrelevant.

### Milestone B — inventory ready

| | **Old (pre-correction)** | **New (this change)** |
|---|---|---|
| Signal | `openingCount >= 1` for `OPENING_STOCK` on **any** warehouse in the store for an enabled-product SKU | Shared `assessInventoryReadiness(storeId).ready` |
| Warehouse | Any store warehouse; **not** filtered to Main or `status: active` | Must have **active** warehouse with `type: main`; openings must be on **that** Main |
| Product | Enabled store config (product status not required on movement path in checklist) | Active product + enabled store config |
| Direct opening | Counted like any opening | Qualifies if `OPENING_STOCK` on active Main for eligible SKU and `referenceType` is **not** `inventory_import` |
| Import opening | Any posted opening counted, including from `PARTIAL` batches | Qualifies only if batch `status === COMPLETED`, row `mode === opening`, row `status === POSTED`, `movementId` set, movement verifies as `OPENING_STOCK` on Main with `referenceType=inventory_import` and `referenceId=batchId`, SKU eligible |
| Incomplete import | Could satisfy via posted rows | Does **not** satisfy via import (`PARTIAL` / `STAGED` / `PROCESSING` / `EXPIRED`) |
| Mixed | Not distinguished | Direct qualifying opening can satisfy while a separate import remains incomplete |
| Skip cookie | Never completed checklist; Ready showed Skipped | Still never satisfies Milestone B |

No persisted Milestone B flag was introduced.

---

## 3. Source files changed and why

| File | Why |
|---|---|
| `server/onboarding/inventory-readiness.ts` | **New** shared Milestone B calculator |
| `server/onboarding/stock-step.ts` | `hasOpeningStock` ← `assessInventoryReadiness().ready` (Ready page consumer) |
| `server/onboarding/setup-checklist.ts` | Stock step `done` ← same calculator |
| `server/onboarding/setup-checklist.test.ts` | Mock shared calculator; assert stock mirrors `.ready` |
| `server/onboarding/inventory-readiness.test.ts` | **New** unit coverage |
| `server/onboarding/inventory-readiness.postgres.test.ts` | **New** DB-backed coverage of Main/product/import/mixed/consistency |
| `docs/architecture/.../09-milestone-b-readiness-correction-report.md` | This report |

`app/onboarding/ready/page.tsx` already gated “Inventory is ready” on `stock.hasOpeningStock` and did not need logic changes; it inherits the correction via `stock-step.ts`.

---

## 4. Direct vs imported opening stock

| Path | Detection |
|---|---|
| **Direct** | `StockMovement` with `movementType=OPENING_STOCK`, on active Main, eligible SKU, and `referenceType IS NULL` or `referenceType <> 'inventory_import'` |
| **Import** | Gate: import-stamped opening exists on Main → then `InventoryImportRow` (`mode=opening`, `POSTED`, `movementId` set, warehouse=Main) on a `COMPLETED` batch → verify `StockMovement` id/type/warehouse/sku/`referenceType`/`referenceId=batchId` |

Import engine continues to stamp `referenceType: "inventory_import"` and `referenceId: batchId`, and sets `InventoryImportRow.movementId` atomically (unchanged).

---

## 5. Completed import verification

Persisted chain only (no timestamps / names / approximate qty):

1. `InventoryImportBatch.status = COMPLETED` (and `storeId` match)  
2. `InventoryImportRow`: `mode=opening`, `status=POSTED`, `warehouseId=active Main`, `movementId` + `skuId` non-null  
3. SKU belongs to active product enabled for the store  
4. `StockMovement` at `movementId` matches `OPENING_STOCK` + Main + SKU + `referenceType=inventory_import` + `referenceId=batchId`

Broken `movementId` / mismatched `referenceId` → not ready.

Receipt-only completed batches → not ready (`mode=receipt` excluded).

---

## 6. Inactive warehouses and ineligible products

- Active Main required: `warehouse.findFirst({ storeId, type: "main", status: "active" })`.  
- Openings on satellite / other types / inactive Main do not qualify.  
- Eligible SKU: `product.status = active` and `storeConfigs` some `{ storeId, enabled: true }`.  
- Disabled, inactive, or unconfigured products’ openings do not qualify.

---

## 7. Tests added, executed, results

### Unit (mocks)

```
npx vitest run server/onboarding/inventory-readiness.test.ts \
  server/onboarding/setup-checklist.test.ts
→ 20 passed
```

Plus regression:

```
DATABASE_URL=postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public \
  npx vitest run server/onboarding/onboarding-eligibility.test.ts \
  server/onboarding/onboarding-routes.test.ts \
  server/inventory/opening-stock-exclusivity.test.ts
→ all passed (eligibility 30, routes 57, G1 unit 12)
```

### Database-backed (local Docker `:5435` only)

```
DATABASE_URL=postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public \
  npx vitest run server/onboarding/inventory-readiness.postgres.test.ts \
  --no-file-parallelism
→ 21 passed
```

Also:

```
… onboarding-domain.postgres.test.ts → 32 passed
… opening-stock-exclusivity.postgres.test.ts → 3 passed
```

### Scenario map

| # | Scenario | Coverage |
|---|---|---|
| 1–5 | Active Main / other WH / inactive Main / no Main / no opening | PG + unit |
| 6–9 | Product eligibility | PG |
| 10–16 | Import COMPLETED / PARTIAL / EXPIRED / STAGED / PROCESSING / receipt-only / other WH / broken link | PG (+ unit for COMPLETED path) |
| 17 | PARTIAL import + direct opening → ready via direct | PG + unit |
| 18 | Ready context ≡ checklist stock | PG |
| 19–20 | Skip cookie irrelevant to readiness | PG (cookie mock absent; calculator DB-only) |
| 21 | Existing-tenant workspace access | `onboarding-eligibility` unchanged; 30 unit + PG eligibility passed |
| 22 | G1 unchanged | `opening-stock-exclusivity` unit + PG passed |

---

## 8. Database-backed verification / limitations

- **Performed:** Local Docker Postgres on port **5435** with G23 tables present. Import relationships seeded as durable batch/row/movement rows (not mocks).  
- **Not performed:** Neon / production / shared remotes.  
- **Env note:** Postgres suites **force** `DATABASE_URL` to local Docker via `vi.hoisted` so a developer `.env` pointing at Neon cannot silently run remote.  
- **Schema gap:** `InventoryImportBatchStatus` has no `FAILED` value. Scenario “failed batch with posted rows” is covered by **`EXPIRED`** and **`PARTIAL`** (incomplete / non-COMPLETED). A batch that reaches `COMPLETED` with some `FAILED_BUSINESS` rows and a posted Main opening **does** qualify under the approved COMPLETED rule.

---

## 9. Historical data / edge cases

- Existing openings on non-Main or later-deactivated Main **stop** counting toward Milestone B (correct under new rules; no silent data rewrite).  
- Openings posted under `PARTIAL` imports **stop** counting until the batch is `COMPLETED` **or** a separate direct opening qualifies.  
- Orphan import-stamped movements without matching `POSTED` row + COMPLETED batch do not qualify.  
- No backfill / repair migration.

---

## 10. Milestone A / existing-tenant login

- `resolveOnboardingState` / post-login path **not** changed for stock prerequisites.  
- Eligibility tests remain green.  
- Skip cookie still only affects Ready **copy** and interstitial routing, never checklist stock completion or `assessInventoryReadiness`.

---

## 11. Migrations and remotes

- **No migrations applied.**  
- **No production / Neon / other shared remote databases accessed.**  
- Local Docker used only for tests.

---

## Final status

**MILESTONE B CORRECTION COMPLETE — READY FOR PRODUCT OWNER REVIEW**
