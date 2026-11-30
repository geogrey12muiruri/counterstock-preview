# 05 — Audit Completion Report

| Field | Value |
|---|---|
| **Date** | 2026-11-08 |
| **Branch / commit** | `main` / `4cb0261966b2560098bbf8909fd1a6dae22c799b` |
| **Working tree before** | Dirty: onboarding + inventory reliability changes; many untracked docs/migrations (~95 paths) |
| **Working tree after** | Same dirty tree **plus** this folder’s five markdown deliverables only |
| **Final status** | **AUDIT COMPLETE — READY FOR PRODUCT OWNER REVIEW** |

---

## 1. Scope inspected

| Area | Paths (representative) |
|---|---|
| Registration / verify / session | `app/api/auth/register`, `server/identity/auth-service.ts`, `lib/auth/post-login-path.ts`, `lib/onboarding/self-serve.ts` |
| Onboarding routes / eligibility | `server/onboarding/onboarding-*.ts`, `app/onboarding/**`, `components/onboarding/**` |
| Store / warehouse | `server/tenancy/store-service.ts`, warehouse create defaults |
| First product | `server/onboarding/first-product.ts`, `server/catalogue/product-service.ts` |
| Stock interstitial | `stock-step.ts`, `StockTheBooksForm`, `api/onboarding/stock-skip` |
| Inventory import UI/API | `useInventoryImportFlow`, `import-columns.ts`, `inventory-import-service.ts`, `ImportResultsStep`, batch APIs |
| Integrity docs | `docs/architecture/inventory-reliability/02–09`, G1/G23; `onboarding-inventory-ux-redesign.md` |
| Schema | `prisma/schema.prisma`; migration `20261108180000_g23_inventory_import_batches` |

**Not inspected as E2E browser run.** No production/Neon mutation. No application code changes in this task.

---

## 2. Actual journey established

Self-serve OWNER: **Register → verify (session) → welcome → location (Store+Main warehouse) → first product (stocked Product+SKU+enable) → stock interstitial (opening / skip / import deep-link) → ready → `/workspace/inventory`**, with optional G23 stock import (warehouse+sku+quantity; opening|receipt).

Login completion = **product enabled** (M2). Inventory truth (M3) is guided but not a login gate.

---

## 3. Confirmed strengths

- Atomic signup (User+Org+OWNER+Subscription).  
- Main warehouse created with store; org/store scoping on import resolve.  
- Stock only via approved commands; G1 preserved on import.  
- Stock import does **not** create/update catalogue.  
- G23 server behavior matches approved D-G23-1…5 in code; local Docker has batch table.  
- Recent onboarding stock step + inventory landing improve the path without theme change.

---

## 4. Critical gaps

1. **Hybrid catalogue spreadsheets** vs stock-only import (warehouse required; unknown SKUs fail late).  
2. **No single-warehouse default** after Main was just created.  
3. **`defaultMode` UI bug** when Mode column absent.  
4. **Integer-only CSV** vs measured products.  
5. **Preview without ref resolution.**  
6. **G23 resume UX missing** after panel/browser leave.  
7. **Milestone messaging** (Ready / Till vs empty stock).  
8. **G23 migrate** not assumed on Neon/shared envs.

---

## 5. Outstanding uncertainties

| Item | Note |
|---|---|
| Catalogue import maturity for go-live | Stock path confirmed; full catalogue-import E2E as onboarding alternative **PARTIALLY** covered — treat as dependency for D-ONB-2 |
| Whether local G23 migrate matches all environments | Local table present; remote not audited |
| Real user spreadsheet variants | Example hybrid sheet used as stress case; not exhaustive |

---

## 6. Decisions required

See `04-product-owner-decision-register.md` — **D-ONB-1…8**. Highest leverage: D-ONB-1, D-ONB-2, D-ONB-6, D-ONB-7.

---

## 7. Architecture preservation

Proposed journey **preserves** Product/Service split, `applyStockChange`, G1 exclusivity, and G23 policies. It does **not** authorize stock import to become catalogue import.

---

## 8. Recommended next narrowly scoped task

**After PO answers D-ONB-1, D-ONB-2, D-ONB-6 (and migrate D-ONB-7 if needed):**  
Implementation brief for (1) single-WH import default + (2) import onboarding copy/prerequisites + (3) fix `defaultMode` bug — still **no** theme work, **no** G1 weakening.

Do **not** start implementation until explicit authorization.

---

## 9. Deliverables

| Doc | Path |
|---|---|
| 01 Current audit | `docs/architecture/onboarding-inventory-journey/01-current-implementation-audit.md` |
| 02 Gaps | `docs/architecture/onboarding-inventory-journey/02-business-rules-and-journey-gaps.md` |
| 03 Proposed journey | `docs/architecture/onboarding-inventory-journey/03-proposed-user-journey.md` |
| 04 PO decisions | `docs/architecture/onboarding-inventory-journey/04-product-owner-decision-register.md` |
| 05 This report | `docs/architecture/onboarding-inventory-journey/05-audit-completion-report.md` |

---

## 10. Checks performed

- Read-only code/doc inspection (multi-path).  
- `git` branch/commit/status.  
- Read-only Docker: `to_regclass('InventoryImportBatch')` → present on local `:5435`.  
- No `migrate`, no reset, no app code edits.
