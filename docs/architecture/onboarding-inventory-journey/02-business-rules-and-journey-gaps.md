# 02 — Business Rules and Journey Gaps

Prioritized against a first-time shop owner reaching **correct, operational inventory** without weakening G1/G23/catalogue boundaries.

Severity: **P0** blocks correct go-live · **P1** major friction / integrity confusion · **P2** polish / edge.

---

## P0 — Hybrid spreadsheet vs stock-only import

| | |
|---|---|
| **Current** | Users often upload catalogue-style sheets (`product_name`, prices, `opening_stock`, no `warehouse`). Import demands warehouse+sku+quantity mapping; catalogue columns ignored; unknown SKUs fail at commit. |
| **Expected** | Either (a) clear pre-import guidance that stock import requires existing SKUs + warehouse column, with a path to catalogue import first, or (b) an explicit two-phase go-live (catalogue then stock). |
| **Business impact** | First import attempt fails or feels broken; owner believes “import products” is the stock feature. |
| **Integrity impact** | Low if failures are INVALID — no bad stock. Risk is operational abandonment. |
| **Resolution** | Separate UX for “import products” vs “import opening stock”; onboarding import path should state prerequisites and offer warehouse default (see P0-2). |
| **PO approval** | **Yes** — onboarding scenario policy (catalogue-first vs stock-only). |

---

## P0 — No single-warehouse default on import

| | |
|---|---|
| **Current** | Immediately after creating `Main warehouse`, import still requires a warehouse **column** on every row. |
| **Expected** | Single active warehouse → safe default for all rows (still show which location); multi-warehouse → require column. |
| **Business impact** | Unnecessary map step; spreadsheet templates without warehouse fail. |
| **Integrity impact** | None if default is the only active WH; must not cross stores. |
| **Resolution** | Preview/commit: if mapping.warehouse missing and store has exactly one active warehouse, inject that warehouse identity. |
| **PO approval** | **Yes** — confirm single-WH default is allowed. |

---

## P0 — Milestone A vs B confusion

| | |
|---|---|
| **Current** | Login/`complete` = product enabled. Stock skip is a cookie. Ready can say “Skipped.” Checklist stock step may still be incomplete. User can reach Till with zero balances. |
| **Expected** | Clear language: workspace access ≠ inventory ready; POS needs sell price **and** stock for stocked items. |
| **Business impact** | Empty till / oversell confusion. |
| **Integrity impact** | Engine correctly blocks insufficient stock; UX over-claims “ready.” |
| **Resolution** | Copy + checklist prominence; optional soft gate messaging on Till when no stock (not bypass engine). |
| **PO approval** | **Yes** — whether Till should warn when setup stock incomplete. |

---

## P1 — Import `defaultMode` UI ineffective without Mode column

| | |
|---|---|
| **Current** | Upload UI: “Used when the file has no Mode column.” Normalize sets `modeRaw = "opening"` when mode unmapped; `r.mode ?? defaultMode` never sees `undefined`. |
| **Expected** | UI defaultMode applies when Mode column absent/blank. |
| **Business impact** | Operator selects Receipt default, still posts openings (or opposite confusion). |
| **Integrity impact** | Wrong movement type vs intent; G1 may fire incorrectly. |
| **Resolution** | Fix normalize to leave mode unset when unmapped; apply `defaultMode` once. |
| **PO approval** | No (bugfix aligned with existing UI copy). |

---

## P1 — CSV integers block measured quantities

| | |
|---|---|
| **Current** | Import normalize requires `Number.isInteger(quantity)`. Domain/`positiveQtySchema` allows ≤4dp; measured products exist. |
| **Expected** | Import accepts scale-valid quantities; discrete products still reject fractions at command layer. |
| **Business impact** | Measured catalogue cannot go-live via import with fractional on-hand. |
| **Integrity impact** | Over-restrictive, not under-restrictive. |
| **Resolution** | Align CSV parse with `hasValidQtyScale` + per-SKU `quantityMode` at resolve/commit. |
| **PO approval** | **Yes** if changing published “whole number” import UX copy. |

---

## P1 — Preview does not resolve warehouse/SKU

| | |
|---|---|
| **Current** | Preview is parse-only; commit discovers `SKU_NOT_FOUND` / warehouse errors. |
| **Expected** | Preview (or a “validate” step) resolves refs so commit surprises shrink. |
| **Business impact** | False confidence after preview. |
| **Integrity impact** | Low — failures are row INVALID; G23 preserves posted. |
| **Resolution** | Optional resolve-on-preview using same `resolveRowRefs`. |
| **PO approval** | Recommended yes (scope/cost). |

---

## P1 — G23 durable recovery not exposed in UI after leave

| | |
|---|---|
| **Current** | submissionKey held in component ref; panel reset clears it. Batch APIs exist; Inventory has no “resume batch” entry. |
| **Expected** | After partial commit, user can reopen results/resume from Inventory (list recent batches or deep link). |
| **Business impact** | Partial import feels lost after refresh despite server durability. |
| **Integrity impact** | Server-safe; UX recovery gap only. |
| **Resolution** | Surface recent `InventoryImportBatch` for store; wire existing GET/POST batch routes. |
| **PO approval** | **Yes** for UX scope; G23 server decisions already approved. |

---

## P1 — G23 migration not universally applied

| | |
|---|---|
| **Current** | Code complete; local Docker has `InventoryImportBatch`; Neon/other may not. |
| **Expected** | Durable import operational wherever customers test. |
| **Business impact** | Environments without migrate fall back / fail on batch tables. |
| **Integrity impact** | High if UI assumes G23 against non-migrated DB. |
| **Resolution** | Authorize migrate per environment; verify Postgres suite. |
| **PO approval** | **Yes** — migrate authorization (already gated). |

---

## P2 — First product required before catalogue import path

| | |
|---|---|
| **Current** | Eligibility blocks “complete” until one active enabled product; soft skip to workspace exists but login returns to product. |
| **Expected** | Shops with spreadsheet catalogues may want catalogue import first without a dummy SKU. |
| **Business impact** | Forced seed product that may be discarded. |
| **Integrity impact** | None. |
| **Resolution** | Allow Milestone A via catalogue import success **or** keep seed product but label it optional seed. |
| **PO approval** | **Yes**. |

---

## P2 — Stock-skip cookie is not durable business state

| | |
|---|---|
| **Current** | Skip = httpOnly cookie per org; clearing cookies re-opens stock interstitial on Ready/Stock URLs. |
| **Expected** | Explicit “start without stock” preference durable **or** accept checklist-only (no Ready claim). |
| **Business impact** | Mild re-prompting. |
| **Integrity impact** | None. |
| **Resolution** | Prefer not inventing DB fields yet; keep cookie + checklist honesty. |
| **PO approval** | Only if requiring durable skip flag. |

---

## P2 — Opening stock vs product education

| | |
|---|---|
| **Current** | Product step then stock step — improved vs prior combined form. Copy still light on “SKU is the stock identity.” |
| **Expected** | Show generated SKU on stock/ready so import templates can match. |
| **Business impact** | Import uses wrong codes. |
| **Integrity impact** | INVALID rows, not corrupt stock. |
| **Resolution** | Display SKU on stock step + Ready; template hint. |
| **PO approval** | No. |

---

## Strengths (do not regress)

1. Register atomic User+Org+OWNER+Subscription.  
2. Store create always provisions Main warehouse in-org.  
3. Stock mutations only through approved commands / `applyStockChange`.  
4. G1 exclusivity preserved on import.  
5. Stock import does not upsert catalogue (architecture-correct).  
6. G23 decisions D-G23-1…5 implemented in code.  
7. Onboarding stock interstitial + inventory landing (P0/P1 UX redesign) align directionally with inventory vision without theme change.

---

## Gap index (quick)

| ID | Gap | Sev | PO? |
|---|---|---|---|
| G-IMP-HYBRID | Catalogue spreadsheet vs stock-only | P0 | Yes |
| G-IMP-WH-DEFAULT | Single-WH default missing | P0 | Yes |
| G-MILESTONE | Ready vs inventory-ready messaging | P0 | Yes |
| G-MODE-DEFAULT | defaultMode bug | P1 | No |
| G-QTY-INT | Integer-only CSV | P1 | Yes |
| G-PREVIEW-RESOLVE | Preview without ref check | P1 | Yes |
| G-G23-UI | No batch resume UI | P1 | Yes |
| G-G23-MIG | Migrate not universal | P1 | Yes |
| G-CAT-FIRST | Forced first product | P2 | Yes |
| G-SKIP-COOKIE | Skip not DB-durable | P2 | Maybe |
| G-SKU-VISIBLE | SKU not shown for import prep | P2 | No |
