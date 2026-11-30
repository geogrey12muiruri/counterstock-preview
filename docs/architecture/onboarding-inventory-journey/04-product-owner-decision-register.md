# 04 — Product Owner Decision Register

Only decisions that need PO input. **Do not reopen** approved G1 / G23 D-G23-1…5 / Product–Service split / tracking honesty (G5) unless evidence contradicts — none found that requires reopening those.

---

## D-ONB-1 — Single-warehouse default on stock import

**Question:** When a store has exactly one active warehouse, may stock import omit the warehouse column and default all rows to that warehouse?

| Option | Consequence |
|---|---|
| **A — Allow default (recommended)** | Removes map friction for first-run; banner shows which location; multi-WH still requires column. |
| B — Always require column | Template discipline; higher first-run failure for hybrid sheets. |

**Why it matters:** Directly matches the observed “warehouse missing” failure after Main warehouse was just created.  
**Architecture deps:** Store-scoped warehouse list already used in `resolveRowRefs`.  
**Integrity:** Safe if limited to **one active** warehouse in the **current store**.

---

## D-ONB-2 — Catalogue-first vs forced seed product

**Question:** Must every new org create a manual first product before workspace “complete,” or can Milestone A be satisfied by catalogue import alone?

| Option | Consequence |
|---|---|
| A — Keep mandatory seed product | Simple gate; may create throwaway SKU. |
| **B — Allow catalogue import to satisfy M2 (recommended if catalogue import is first-class)** | Better for spreadsheet-heavy shops; requires clear product-import path. |
| C — Soft-optional seed (current soft skip + hard login return) | Status quo friction. |

**Why it matters:** Stock import cannot create SKUs; shops with full sheets need catalogue before stock.  
**Deps:** Existing product import module / Product–Service boundary.

---

## D-ONB-3 — Meaning of “ready” and Till access

**Question:** After onboarding Ready, may users open Till with zero opening stock, and should the UI warn?

| Option | Consequence |
|---|---|
| **A — Allow Till; warn if stock checklist incomplete (recommended)** | No engine bypass; honest UX. |
| B — Soft-block Till until M3 | Stronger guidance; may annoy empty-start sellers of services-only later. |
| C — No warning | Current risk of confusion. |

**Why it matters:** Ready copy vs empty inventory.  
**Deps:** Checklist live counts; POS already enforces stock for stocked lines.

---

## D-ONB-4 — Import quantity decimals (measured products)

**Question:** Should stock import accept non-integer quantities (≤4 decimal places), enforcing discrete vs measured per SKU at commit?

| Option | Consequence |
|---|---|
| **A — Yes, align with domain (recommended)** | Measured go-live via import; update UI copy. |
| B — Keep integers-only | Simpler sheets; blocks measured import. |

**Why it matters:** UI says whole numbers; domain supports measured.  
**Deps:** `quantityMode`, `positiveQtySchema`, import normalize.

---

## D-ONB-5 — Preview must resolve warehouse/SKU before commit?

**Question:** Should preview (or an explicit Validate step) run `resolveRowRefs` so users see SKU/warehouse errors before commit?

| Option | Consequence |
|---|---|
| **A — Yes for onboarding/import UX (recommended)** | Fewer commit surprises; extra read load. |
| B — Keep ephemeral parse-only preview | Faster; worse first-run trust. |

**Why it matters:** Hybrid sheets look “mapped” then fail on unknown SKUs.  
**Deps:** Existing resolve helper; still no catalogue writes.

---

## D-ONB-6 — Expose G23 batch resume in Inventory UI

**Question:** After leaving the import panel, should Inventory list recent batches so users can open results / retry PARTIAL?

| Option | Consequence |
|---|---|
| **A — Yes, thin UI over existing batch APIs (recommended)** | Makes G23 recovery real for operators. |
| B — In-panel only | Server durable but UX fragile on refresh. |

**Why it matters:** Approved G23 recovery is incomplete without a surface.  
**Deps:** D-G23-2/4 already approved; APIs under `app/api/inventory/import/batches/`.

---

## D-ONB-7 — Authorize G23 migration on shared/non-local environments

**Question:** Which environments may receive `20261108180000_g23_inventory_import_batches`?

| Option | Consequence |
|---|---|
| Local only (current practical) | Dev/test durable import; preview/prod without tables risk. |
| **Staging then prod when ready (recommended path)** | Full G23 ops. |

**Why it matters:** Code assumes batch tables; `.env` often points at Neon.  
**Deps:** Existing migrate authorization practice; do not apply from this audit.

---

## D-ONB-8 — Durable “start without stock” preference

**Question:** Is cookie-based skip enough, or must “start empty” be a persisted org/store preference?

| Option | Consequence |
|---|---|
| **A — Cookie + checklist only (recommended for now)** | No schema change; Ready can show Skipped. |
| B — Persist flag | Cross-device consistency; new field. |

**Why it matters:** Avoid inventing fields before necessity.  
**Deps:** Principle 6; existing checklist.

---

## Explicitly not reopened

| Topic | Reason |
|---|---|
| G1 opening exclusivity | Correct; import honors `OPENING_ALREADY_SET` |
| G23 D-G23-1…5 | Implemented in code; only migrate + UI resume outstanding |
| Stock import must not create products | Confirmed; keep |
| Services are not stock-tracked via Product movements | Keep |
| Light theme | Deferred by PO instruction |

---

## Suggested decision order

1. D-ONB-7 (migrate) — unblocks real G23 ops where needed  
2. D-ONB-1 + D-ONB-2 — first-run spreadsheet success  
3. D-ONB-6 — recovery UX  
4. D-ONB-4 + D-ONB-5 — correctness/trust  
5. D-ONB-3 + D-ONB-8 — messaging / empty-start policy  
