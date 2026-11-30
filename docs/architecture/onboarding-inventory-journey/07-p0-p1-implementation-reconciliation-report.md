# 07 — P0/P1 Implementation Reconciliation Report

| Field | Value |
|---|---|
| **Date** | 2026-11-09 |
| **Branch / commit** | `main` / `4cb0261966b2560098bbf8909fd1a6dae22c799b` |
| **Final status** | **P0/P1 COMPLETE WITH LIMITATIONS — REVIEW REQUIRED** |
| **Theme** | Dark retained (P2 not started) |

---

## 1. Working-tree status

### Before

~100 dirty/untracked paths (inventory reliability G1/G23/G24/G5/G26, onboarding stock step, Phase 1 import defaults, audit docs `01`–`06`, Service catalogue migrations, etc.). **Not assumed owned by this task.**

### After

Same preserved tree, plus:

- `WORKSPACE_BRAND_HOME` → Inventory + nav test  
- Ready page Milestone A/B honesty + secondary text links  
- Redesign draft corrected  
- This report (`07`)

No reset/stash/clean. No commit/push/migrate/deploy.

---

## 2. Files changed in this reconciliation

| Path | Change |
|---|---|
| `lib/navigation/workspace-nav.ts` | Brand home → `/workspace/inventory` |
| `lib/navigation/workspace-nav.test.ts` | Brand home + Stock order assertions |
| `app/onboarding/ready/page.tsx` | Honest Ready copy; secondary links |
| `server/onboarding/onboarding-routes.test.ts` | Ready copy expectations |
| `docs/architecture/onboarding-inventory-ux-redesign.md` | Status + G1–G26 honesty + milestones |
| `docs/architecture/onboarding-inventory-journey/07-…` | This report |

---

## 3. P0 — findings and status

| Requirement | Verified behaviour | Status |
|---|---|---|
| `/workspace` → Inventory | `app/workspace/page.tsx` redirects to `/workspace/inventory` | **Complete** |
| Brand home matches landing | Was Overview — **corrected** to Inventory | **Complete** |
| Stock nav: Inventory → Transfers → Warehouses | `WORKSPACE_NAV` order + test | **Complete** |
| Warehouses admin, not home | Nav + landing | **Complete** |
| Existing tenants not trapped | Eligibility `complete` at product enable; stock interstitial soft | **Complete** |
| Empty inventory OK | Inventory page loads empty lists | **Complete** (code path) |
| Checklist in shell | Live `getStoreSetupChecklist` via workspace layout | **Complete** |

Draft claim “P0 Done” was **mostly true**; brand-home mismatch was the material P0 defect fixed here.

---

## 4. P1 — findings and status

| Requirement | Verified behaviour | Status |
|---|---|---|
| Location + Main warehouse | `createStoreForOrganization` creates `Main warehouse` | **Complete** |
| First product = catalogue seed | Name-only form → `createFirstProductForOnboarding`; no opening on form | **Complete** |
| Stock the books paths | Opening API / import deep-link / skip cookie | **Complete** |
| Opening uses inventory engine + G1 | `POST /api/inventory/opening-stock` → `initializeOpeningStock` | **Complete** |
| Import path honest about G23 | Panel uses G23 commit; no false “resume anywhere” claim in P1 copy | **Complete with limitations** |
| Skip ≠ inventory ready | Cookie for journey; checklist uses `OPENING_STOCK` count | **Complete** |
| Ready Done/Skipped | Updated headings: Inventory vs Workspace ready | **Complete** |
| Primary CTA Open inventory | Present; secondary = text links | **Complete** |

### Skip persistence (actual)

- Cookie `bkg_onboarding_stock_skipped` = organizationId.  
- Survives navigation/refresh while cookie present.  
- Cleared cookies can re-open stock interstitial on Ready/Stock routes.  
- **Does not** mark checklist stock done.  
- Import choice also sets skip to avoid interstitial loop — openings still required for Milestone B.

No new DB fields introduced (per authorization).

---

## 5. Milestone A and B behaviour

| | Milestone A | Milestone B |
|---|---|---|
| Meaning | Workspace access | Inventory ready |
| Gate | Active enabled product | ≥1 opening stock for enabled SKU in store |
| Login | Routes to workspace when A met | Not required |
| Skip | Allowed for journey | **Does not** satisfy B |
| Ready UI | Always A when page renders | “Inventory is ready” only if openings exist |

---

## 6. Inventory reliability capability verification

| ID | Classification | Evidence |
|---|---|---|
| G1 | **IMPLEMENTED AND VERIFIED** (local) | Code + tests; local index `StockMovement_opening_stock_warehouse_sku_key` present |
| G23 | **IMPLEMENTED WITH LIMITATIONS** | Code + local `InventoryImportBatch`; batch resume UI incomplete; Neon migrate not assumed |
| G24 | **IMPLEMENTED WITH LIMITATIONS** | `warehouse-deactivation.ts` + tests; not onboarding-critical |
| G5 | **IMPLEMENTED WITH LIMITATIONS** | `tracking-policy.ts` + form constraints |
| G26 | **IMPLEMENTED WITH LIMITATIONS** | Integrity service/API/tests; **no** P3 operator dashboard |

Draft wording that implied a full “G1–G26 shipped guarantees” spine was **corrected** in the redesign draft.

---

## 7. Tests run and results

```text
npx vitest run \
  lib/navigation/workspace-nav.test.ts \
  server/onboarding/onboarding-routes.test.ts \
  server/onboarding/onboarding-eligibility.test.ts \
  server/onboarding/setup-checklist.test.ts \
  lib/inventory/import-columns.test.ts \
  server/inventory/inventory-import-service.test.ts \
  server/inventory/opening-stock-exclusivity.test.ts
```

**Result: 7 files, 141 tests, all passed** (2026-11-09).

**Not claimed:** full browser E2E registration journey; Postgres G23 concurrency suite against every environment.

Read-only local DB check: G1 index + G23 table present on Docker `:5435`.

---

## 8. Outstanding defects and decisions

| Item | Severity | Notes |
|---|---|---|
| Skip cookie durability | Limitation | Documented; durable preference = separate PO decision (D-ONB-8) |
| G23 resume after panel close | Limitation | D-ONB-6; not P0/P1 scope |
| G23/G1 migrate on shared envs | Ops | Authorize per environment |
| Integer-only import qty | Limitation | D-ONB-4 deferred |
| Overview soft-landing when checklist incomplete | Design option | Landing is Inventory always (resolved D-ONB decision) |

---

## 9. P2 / P3 deferred

- **P2:** Light theme, AppShell token flip, density pass.  
- **P3:** G26 integrity entry UI / broader import results polish.

---

## 10. Completion criteria checklist

| Criterion | Met |
|---|---|
| Workspace landing Inventory | Yes |
| Warehouses admin destination | Yes |
| Stock step integrated | Yes |
| Opening via authoritative engine | Yes |
| Import navigation honest | Yes (with G23 limits documented) |
| Skip ≠ inventory ready | Yes |
| Ready summary accurate | Yes (fixed this pass) |
| Checklist persisted stock | Yes |
| Existing tenants not trapped | Yes |
| Docs accurate | Yes (redesign + this report) |

---

## Final status

**P0/P1 COMPLETE WITH LIMITATIONS — REVIEW REQUIRED**

Limitations are documented (skip cookie, G23 resume UI, env migrates, measured qty). No P2/P3 started.
