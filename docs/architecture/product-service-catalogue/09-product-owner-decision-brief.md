# Product-Owner Decision Brief — Product & Service Catalogue

**Document status:** Product-owner decisions for the **proposed initial release** are **complete**.  
**Architecture status:** Proposed target architecture — **not shipped**.  
**Implementation authorization:** **Not granted.** Approvals below are requirements decisions only.

| Meta | Value |
|------|--------|
| Authoritative architecture | `04-consolidated-product-service-architecture-specification.md` |
| Technical validation | `08-technical-feasibility-validation.md` |
| Code baseline | `main` @ `4cb0261966b2560098bbf8909fd1a6dae22c799b` |
| Initial-release product decisions | Settled (15 approved + D-COUNTER-PRICE deferred) |

---

## 1. Approval boundary

| Decisions in this brief do | Decisions in this brief do **not** |
|----------------------------|-------------------------------------|
| Lock initial-release product requirements for Option C | Authorize application, schema, migration, API, UI, or deployment work |
| Close the product-owner decision register for MVP scope | Mark technical feasibility gaps as solved |
| Unblock a **future, separate** implementation-planning or implementation instruction | Start coding by themselves |

**Product-owner approval is not implementation authorization.**

---

## 2. Initial-release outcome (approved)

CounterStock will adopt **Option C**: an **independent Service catalogue** alongside Products.

| Keep | Add (MVP) | Sell |
|------|-----------|------|
| Products (stocked / non-stocked), SKUs, inventory | Services with store-specific prices and dedicated store availability config | One POS ticket with typed PRODUCT and SERVICE lines |

**Approved MVP boundaries:**

- Service-only orders may have no warehouse; any PRODUCT line (including non-stocked) requires a warehouse.
- Only stocked PRODUCT lines affect inventory; SERVICE lines never do.
- Historical name/code snapshots required at launch for product and service lines.
- Repeated same-service selection consolidates quantity in the POS cart.
- Order-level discount; product/service **gross** before discount; discount once; net collected separate — no allocation formula.
- Permissions: `services.read` / `services.write` (separate from catalogue).
- Reporting: separate product/service revenue at API **and** overview/dashboard.
- Preserve product CSV alias `service` → `non_stocked`; never auto-create Services from product import.
- No service duration; no service categories in MVP.
- POS creates service sales first; counter-order service **creation** deferred.
- Shared order readers must support typed lines before SERVICE writes are enabled.

**Explicitly out of initial release / future:** duration field, service categories, counter service writes, automatic non_stocked→Service conversion, appointments, packages, commissions, consumable recipes, GL/tax.

---

## 3. Decision register — initial release

Owner responses recorded. Recommendations from the earlier brief are superseded by these outcomes where they differ in wording; substance matches the approved interpretations.

### A. Foundational

| ID | Outcome | Interpretation | Status |
|----|---------|----------------|--------|
| **D-GO** | **APPROVE** | Adopt Option C: independent Service catalogue alongside Products. | **APPROVED** |
| **D-CAT** | **NO_CATEGORIES_MVP** | Services launch without categories. Do not share Product categories. Dedicated Service categories may be considered later. | **APPROVED** |
| **D-DUR** | **DEFER** | Do not introduce a Service duration field in MVP. | **APPROVED** (deferral) |

### B. Configuration and commercial rules

| ID | Outcome | Interpretation | Status |
|----|---------|----------------|--------|
| **D-PRICE** | **STORE_SPECIFIC** | Each store maintains its own Service selling price. A Service requires a configured store price before sale. | **APPROVED** |
| **D-CFG** | **DEDICATED_CONFIG** | Availability via dedicated store-level Service configuration, separate from pricing. | **APPROVED** |
| **D-WH** | **NULL_FOR_SERVICE_ONLY** | Service-only orders may have `warehouseId = null`. | **APPROVED** |
| **D-WH-PRODUCT** | **ANY_PRODUCT** | Any order containing a PRODUCT line (including non-stocked) requires a warehouse. | **APPROVED** |

### C. Checkout and transactions

| ID | Outcome | Interpretation | Status |
|----|---------|----------------|--------|
| **D-SNAP** | **REQUIRED_AT_LAUNCH** | Historical sales-line snapshots required at launch for Products and Services. | **APPROVED** |
| **D-CART-SVC** | **CONSOLIDATE** | Repeated selections of the same Service consolidate into one cart line with increased quantity. | **APPROVED** |
| **D-DISC** | **ORDER_LEVEL_GROSS** | Order-level discounts; Product and Service gross separately before discount; discount once at order level; net collected separately; no allocation formula in MVP. | **APPROVED** |
| **D-COUNTER** | **POS_FIRST** | Service sales creation in initial POS workflow. Counter-order Service creation deferred. Shared readers/screens must support typed lines before Service writes are enabled. | **APPROVED** |

### D. Access, reporting, migration

| ID | Outcome | Interpretation | Status |
|----|---------|----------------|--------|
| **D-PERM** | **SEPARATE_PERMISSIONS** | Introduce `services.read` and `services.write`, separate from catalogue permissions. Does not replace POS checkout authorization. | **APPROVED** |
| **D-RPT** | **API_AND_OVERVIEW** | Separate Product and Service revenue via reporting API and dashboard/overview at launch. Product-only reports must exclude Service lines. | **APPROVED** |
| **D-IMPORT** | **PRESERVE_ALIAS** | Preserve product CSV alias `service` → `non_stocked`. Product imports must never automatically create Services. | **APPROVED** |
| **D-MIG** | **FUTURE_OPT_IN** | Future deliberate opt-in conversion of selected non-stocked Products may be considered. Not MVP; never automatic. Historical transactions remain Product transactions. | **APPROVED** (future policy) |

### E. Deferred — not applicable to initial release

| ID | Outcome | Interpretation | Status |
|----|---------|----------------|--------|
| **D-COUNTER-PRICE** | **DEFERRED** | Not required for initial release because **D-COUNTER** is POS_FIRST. Must be decided before any future counter-order Service creation is authorized. Future *recommendation* (not approved): server-authoritative store-specific Service pricing, not client-supplied unit prices. | **DEFERRED — NOT APPLICABLE TO INITIAL RELEASE** |

---

## 4. Compact approval register

| Decision ID | Decision | Approved / deferred outcome | Owner decision | Status |
|-------------|----------|----------------------------|----------------|--------|
| D-GO | Independent Service catalogue | Option C | APPROVE | **APPROVED** |
| D-CAT | Service categories | No categories in MVP | APPROVE (NO_CATEGORIES_MVP) | **APPROVED** |
| D-DUR | Service duration | Omit in MVP | DEFER | **APPROVED** (deferred from MVP) |
| D-PRICE | Service pricing | Store-specific | APPROVE (STORE_SPECIFIC) | **APPROVED** |
| D-CFG | Store Service availability | Dedicated config | APPROVE (DEDICATED_CONFIG) | **APPROVED** |
| D-WH | Service-only warehouse | Null allowed | APPROVE (NULL_FOR_SERVICE_ONLY) | **APPROVED** |
| D-WH-PRODUCT | Warehouse with any PRODUCT line | Always required | APPROVE (ANY_PRODUCT) | **APPROVED** |
| D-SNAP | Line snapshots | Required at launch | APPROVE (REQUIRED_AT_LAUNCH) | **APPROVED** |
| D-CART-SVC | Duplicate Service selection | Consolidate quantity | APPROVE (CONSOLIDATE) | **APPROVED** |
| D-DISC | Mixed-order discounts / reporting | Order-level + category gross | APPROVE (ORDER_LEVEL_GROSS) | **APPROVED** |
| D-COUNTER | Counter Service writes | POS-first | APPROVE (POS_FIRST) | **APPROVED** |
| D-COUNTER-PRICE | Counter Service price authority | — | DEFER | **DEFERRED — NOT APPLICABLE TO INITIAL RELEASE** |
| D-PERM | Service permissions | `services.read` / `services.write` | APPROVE (SEPARATE_PERMISSIONS) | **APPROVED** |
| D-RPT | Reporting scope | API + overview | APPROVE (API_AND_OVERVIEW) | **APPROVED** |
| D-IMPORT | Import alias / Service creation | Preserve alias; no auto Services | APPROVE (PRESERVE_ALIAS) | **APPROVED** |
| D-MIG | Non-stocked → Service tool | Future opt-in only | APPROVE (FUTURE_OPT_IN) | **APPROVED** |

**Unresolved product-owner decisions for the proposed initial release:** none.  
**D-COUNTER-PRICE** remains deferred until counter Service writes are reconsidered.

---

## 5. Technically required safeguards (unchanged by decisions)

If/when implementation is separately authorized, these remain mandatory (not product preferences):

- Typed PRODUCT / SERVICE lines with exclusive references.
- SQL-owned CHECK and partial unique indexes; remove conflicting full `@@unique([orderId, skuId])`.
- Composite organisation integrity for store Service config/pricing where feasible; app validation where DB cannot yet enforce line-level org FKs.
- Shared order-reader compatibility **before** SERVICE writes.
- Nullable warehouse support **before** service-only orders are written.
- Warehouse required for every order containing a PRODUCT line.
- Inventory only for stocked PRODUCT lines.

Unresolved technical matters (e.g. feature-flag infrastructure, SalesOrderLine composite org FK timing) remain as documented in `08-…` — **not** solved by product approval.

---

## 6. Revision history

| Date | Change |
|------|--------|
| 2026-11-06 | Initial decision brief (all PENDING). |
| 2026-11-06 | **Reconciled:** 15 initial-release decisions recorded as approved; D-COUNTER-PRICE deferred — not applicable to initial release. No implementation authorized. |

---

*Documentation only. No application implementation is authorized by this brief.*
y