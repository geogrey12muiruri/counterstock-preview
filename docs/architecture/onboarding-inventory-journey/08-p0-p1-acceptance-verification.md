# 08 — P0/P1 Acceptance Verification

| Field | Value |
|---|---|
| **Date** | 2026-11-09 |
| **Branch / commit** | `main` / `4cb0261966b2560098bbf8909fd1a6dae22c799b` |
| **Working tree** | 57 modified + 43 untracked (~100 paths); preserved; **no** app/schema changes in this verification |
| **Method** | Source inspection + unit tests + read-only local Docker schema checks |
| **Final status** | **P0/P1 ACCEPTANCE VERIFIED WITH LIMITATIONS — REVIEW REQUIRED** |

Prior report: `07-p0-p1-implementation-reconciliation-report.md`.  
UX direction: `docs/architecture/onboarding-inventory-ux-redesign.md`.

---

## 1. Repository baseline

| Item | Value |
|---|---|
| Branch | `main` |
| HEAD | `4cb0261966b2560098bbf8909fd1a6dae22c799b` |
| Dirty tree | Unrelated + P0/P1 work present; not cleaned |
| Migrations applied (this task) | **None** |
| Production / Neon access | **None** |
| Local Docker `:5435` | Read-only: `InventoryImportBatch` present; G1 index `StockMovement_opening_stock_warehouse_sku_key` present |

---

## 2. Requirement-by-requirement acceptance matrix

| ID | Requirement | Result | Evidence |
|---|---|---|---|
| P0-1 | `/workspace` → Inventory | **PASS** | `app/workspace/page.tsx` |
| P0-2 | Brand home = Inventory | **PASS** | `WORKSPACE_BRAND_HOME` in `lib/navigation/workspace-nav.ts`; test `points the brand home at Inventory` |
| P0-3 | Stock nav Inventory → Transfers → Warehouses | **PASS** | `WORKSPACE_NAV`; test `orders Stock as Inventory → Transfers → Warehouses` |
| P0-4 | Warehouses not default home | **PASS** | Landing + nav order |
| P0-5 | Existing tenants not stock-trapped | **PASS** | `resolveOnboardingState` → `complete` at enabled product; `lib/auth/post-login-path.ts` |
| P1-1 | Location creates Main warehouse | **PASS** | `server/tenancy/store-service.ts` (`Main warehouse`, `type: main`) |
| P1-2 | First product = catalogue only | **PASS** | `FirstProductForm` name-only; `createFirstProductForOnboarding` |
| P1-3 | Stock the books: qty / import / skip | **PASS** | `StockTheBooksForm`; `app/onboarding/stock/page.tsx` |
| P1-4 | Opening via inventory engine + G1 | **PASS** | `/api/inventory/opening-stock` → `initializeOpeningStock` |
| P1-5 | Skip ≠ inventory ready | **PASS** | Cookie vs checklist OPENING_STOCK count |
| P1-6 | Ready distinguishes A vs B | **PASS** | `app/onboarding/ready/page.tsx` headings |
| P1-7 | Checklist live stock state | **PASS** | `getStoreSetupChecklist` stock step |
| P1-8 | Import guidance stock-not-catalogue | **PASS** | `ImportUploadStep` / panel description |
| P1-9 | Single-WH import default | **PASS** | See §5 |
| P1-10 | defaultMode preview=commit | **PASS** | See §5 |

---

## 3. Milestone A / B readiness rule (exact)

### Milestone A — workspace access (eligibility)

**Rule:** Organization has ≥1 store and ≥1 **active** product **enabled** for a store in that org → `OnboardingState.kind === "complete"`.

**Sources:** `server/onboarding/onboarding-eligibility.ts` (`resolveOnboardingState`).  
**Login:** `resolvePostLoginPath` does **not** require openings.  
**Tests:** `onboarding-eligibility.test.ts` (`active enabled product → complete`).

### Milestone B — inventory ready (UI / checklist signals)

There is **no** separate persisted “milestone B” flag. Two related signals:

| Signal | Exact rule | Source |
|---|---|---|
| Ready “Inventory is ready” | `hasOpeningStock === true` where `openingCount >= 1` for `OPENING_STOCK` movements whose warehouse is in the **store** and SKU’s product has an **enabled** store config | `loadOnboardingStockContext` (`stock-step.ts`); Ready page |
| Checklist stock step | Same opening-count predicate (`openingStockCount >= 1`) | `setup-checklist.ts` |

**Also required for stock interstitial context to load:** an **active** warehouse with `type: "main"` plus an active enabled product+SKU (`loadOnboardingStockContext` returns `null` otherwise → workspace fallback).

**Not required by the count:**

- Opening need **not** be on Main specifically (any store warehouse qualifies).  
- Opening need **not** be for the “first” product only (any enabled product’s SKU qualifies).  
- Warehouse in the opening query is **not** filtered to `status: active` (limitation: openings on later-deactivated warehouses would still count).

### Skip / import choice

| Event | Effect on readiness |
|---|---|
| Skip cookie set | Ready may show **Skipped**; checklist stock **still incomplete** |
| Import CTA sets skip cookie | Journey leaves interstitial; readiness only after posted openings |
| Partial / failed import | Posted openings may partially satisfy count; unposted rows do not invent openings; skip cookie alone never completes checklist |

**Cookie:** `bkg_onboarding_stock_skipped` = organizationId (`lib/onboarding/stock-skip-cookie.ts`). Not a stock record.

**Equivalence note vs acceptance prompt:** Prompt asked for Main + enabled product opening. Implementation requires Main for the stock **step context**, but marks “inventory ready” from **any** store opening for an enabled SKU. Documented as the actual equivalent rule (slightly broader than Main×first-product).

---

## 4. G23 capability classification

Sources: `inventory-import-service.ts`, `import-fingerprint.ts`, `useInventoryImportFlow.ts`, `inventory-import-service.test.ts`, `inventory-import-g23.postgres.test.ts`, migration `20261108180000_g23_…`. Local table present; Neon migrate **not** verified here.

| Capability | Classification | Evidence |
|---|---|---|
| Durable batch identity | **IMPLEMENTED AND VERIFIED** (code + local schema + unit) | `InventoryImportBatch` create; PG suite exists |
| Stable client submission key | **IMPLEMENTED AND VERIFIED** | `createInventoryImportSubmissionKey`; body schema; flow ref |
| Same key + same fingerprint recovery | **IMPLEMENTED AND VERIFIED** | `findUnique` by `storeId_submissionKey`; PG test name |
| Same key + different fingerprint conflict | **IMPLEMENTED AND VERIFIED** | 409 `IMPORT_FINGERPRINT_CONFLICT`; unit + PG test |
| New key + identical content warn+allow | **IMPLEMENTED AND VERIFIED** | `findDuplicateContentWarning`; PG test |
| Atomic per-row post + outcome | **IMPLEMENTED AND VERIFIED** | `$transaction` + row status update; unit/PG |
| Concurrent duplicate commit protection | **IMPLEMENTED WITH LIMITATIONS** | Unique `(storeId, submissionKey)` + PG concurrent test; **not re-run** in this verification session |
| Partial-batch semantics | **IMPLEMENTED AND VERIFIED** | `deriveBatchStatus` PARTIAL; PG partial/resume test |
| Successful rows not reposted | **IMPLEMENTED AND VERIFIED** | POSTED terminal; FOR UPDATE skip; PG resume test |
| `OPENING_ALREADY_SET` | **IMPLEMENTED AND VERIFIED** | `FAILED_BUSINESS` mapping; PG test |
| 30-day unfinished payload retention | **IMPLEMENTED AND VERIFIED** (policy in code) | `UNFINISHED_IMPORT_PAYLOAD_RETENTION_DAYS = 30`; expire/purge helpers |
| Posted movement preservation on expire | **IMPLEMENTED AND VERIFIED** (code path) | Expire clears payload; movements kept; UI copy |
| **User-facing recovery after leave/reopen panel** | **IMPLEMENTED WITH LIMITATIONS** | In-session resume via `batchId` + API; **no** list/restore after panel reset / browser leave |

**Do not treat migration files alone as production proof.** Local Docker has tables; shared Neon apply was not verified in this task.

---

## 5. G24 / G5 / G26 classification

### G24 — Warehouse deactivation

| Item | Finding |
|---|---|
| Classification | **IMPLEMENTED WITH LIMITATIONS** |
| Path | Soft deactivate via `warehouse-service` → `assessWarehouseDeactivation` |
| Blockers | Reserved stock; draft/confirmed SO; ordered/partial PO; draft/in-transit transfers (`warehouse-deactivation.ts`) |
| Tests | `warehouse-deactivation.test.ts` (6) |
| Exclusions / limits | Not part of day-1 onboarding; PG suite exists separately; hard-delete paths out of Phase 1 norms |

### G5 — Tracking honesty

| Item | Finding |
|---|---|
| Classification | **IMPLEMENTED WITH LIMITATIONS** |
| Policy | Only `none` writable (`lib/catalogue/tracking-policy.ts`) |
| Server | Catalogue Zod create/update reject non-writable (`lib/validations/catalogue.ts`) |
| Catalogue import | Rejects non-`none` tracking (`product-import-service.ts`) |
| UI | Product form constrained (prior work) |
| Limits | Legacy `lot`/`serial` rows retained; **not** inventory-enforced; labels say “not enforced” |

### G26 — Integrity

| Item | Finding |
|---|---|
| Classification | **IMPLEMENTED WITH LIMITATIONS** |
| Checks | On-hand vs movements; reserved vs confirmed; duplicate openings; movement chain break; orphan movements; reserved on inactive WH |
| API | `GET /api/inventory/integrity` — read-only service |
| Tests | `inventory-integrity.test.ts` (5) |
| Absent | Repair/auto-fix; operator dashboard (P3); not onboarding gate |

---

## 6. Import-defaults verification (Phase 1 authorization)

| Behaviour | Status | Sources / tests |
|---|---|---|
| Single eligible WH auto-selected; column optional | **PASS** | `resolveImportWarehouseContext`; normalize `defaultWarehouseText`; tests in `import-columns.test.ts`, `inventory-import-service.test.ts` |
| Multi WH requires pick or column | **PASS** | Context returns null default; commit 400 without warehouse map; unit test |
| Explicit row warehouse wins | **PASS** | `cellWarehouse \|\| default`; test `does not override an explicit warehouse cell` |
| Ownership / active validation | **PASS** | Preferred id must be active in store; `resolveRowRefs` inactive/missing; foreign preferred → 400 |
| No arbitrary fallback | **PASS** | Zero/multiple without pick → no fill |
| Absent Mode → selected default | **PASS** | normalize + preview test |
| Explicit mode overrides | **PASS** | unit test |
| Blank mode → default | **PASS** | unit test |
| Invalid mode rejected | **PASS** | unit test |
| Preview/commit same effective mode | **PASS** | Both call `normalizeInventoryCsvRows(..., { defaultMode })` |
| Guidance: stock not catalogue create | **PASS** | `ImportUploadStep`, `InventoryImportPanel` |

---

## 7. Existing-tenant / onboarding behaviour

| Check | Result | Basis |
|---|---|---|
| Existing tenants not forced through stock step | **PASS** | Eligibility completes at product; stock is interstitial |
| Register → verify → eligibility | **PASS** | Auth + post-login path (source; no browser E2E this session) |
| New store gets Main WH | **PASS** | `store-service` nested create |
| First product does not silently open stock | **PASS** | Form omits qty; orchestration only opens if qty provided |
| Opening uses authoritative engine | **PASS** | Opening-stock API → commands |
| Ready distinguishes access vs inventory ready | **PASS** | Workspace vs Inventory headings |

**Browser E2E:** not run. Established via source + unit/integration tests + local schema presence only.

---

## 8. Tests executed (this verification)

```text
npx vitest run \
  lib/navigation/workspace-nav.test.ts \
  server/onboarding/onboarding-routes.test.ts \
  server/onboarding/onboarding-eligibility.test.ts \
  server/onboarding/setup-checklist.test.ts \
  lib/inventory/import-columns.test.ts \
  server/inventory/inventory-import-service.test.ts \
  server/inventory/opening-stock-exclusivity.test.ts \
  server/inventory/warehouse-deactivation.test.ts \
  lib/catalogue/tracking-policy.test.ts \
  server/inventory/inventory-integrity.test.ts \
  lib/inventory/import-fingerprint.test.ts
```

**Result: 11 files, 163 tests, all passed.**

Not executed here: full G23 Postgres concurrency suite (files present; would need confirmed migrate + DB harness); browser E2E.

---

## 9. Known limitations and unverified claims

1. **Skip cookie** — journey-only; not durable multi-device preference.  
2. **G23 leave/reopen UI** — in-panel only; no batch picker after reset.  
3. **G23/G1 on Neon/shared** — not verified this session.  
4. **Milestone B count** — any enabled-SKU opening in store (not Main-only / first-product-only); inactive WH openings may still count.  
5. **Import integer quantities** — still integer-only at CSV normalize (deferred D-ONB-4).  
6. **P2/P3** — not started (correct).  
7. **No browser E2E** this acceptance pass.

---

## 10. Discrepancies vs report 07

| Claim in 07 | Acceptance finding |
|---|---|
| Milestone B ≈ opening for “relevant product” / Main | Actual Ready/checklist count is **any** enabled SKU opening in the store; Main required for stock **context** load only |
| G23 “honest about capabilities” | Confirmed; resume-after-leave remains the main UX limit |
| Brand home / Ready honesty | Confirmed present in tree |
| G1–G26 classifications | Confirmed; refined G23 resume to **IMPLEMENTED WITH LIMITATIONS** |

No material false “fully shipped production” claims found in 07 after redesign honesty pass. No silent code fixes performed.

---

## 11. Recommendation

**Accept P0/P1 for Product Owner sign-off with documented limitations.**

The authorized onboarding/inventory UX scope is coherent: Inventory landing, stock interstitial, skip honesty, checklist from persisted openings, import defaults, and reliability modules match their stated classifications.

**Do not** treat this as authorization for P2 theme, P3 integrity UI, G23 resume UI, or environment migrates — those need separate PO decisions.

---

## Final status

**P0/P1 ACCEPTANCE VERIFIED WITH LIMITATIONS — REVIEW REQUIRED**
