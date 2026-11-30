# Consolidated Product and Service Catalogue Architecture Specification

**Status: PROPOSED TARGET ARCHITECTURE — PRODUCT DECISIONS APPROVED FOR INITIAL RELEASE; IMPLEMENTATION NOT AUTHORIZED**

This document describes the **approved initial-release product scope** and the **proposed** technical architecture to realize it.  
**It does not describe shipped behaviour.** No application, schema, migration, or deployment work is authorized by this document alone.

| Meta | Value |
|------|--------|
| Series | `docs/architecture/product-service-catalogue/` |
| Code baseline | branch `main` @ `4cb0261966b2560098bbf8909fd1a6dae22c799b` |
| Prisma (lockfile) | `prisma` / `@prisma/client` **6.19.3** |
| Product decisions | `09-product-owner-decision-brief.md` — **settled for initial release** |
| Technical validation | `08-technical-feasibility-validation.md` |
| Evidence hierarchy | (1) code/schema → (2) migrations → (3) tests → (4) domain docs checked against code → (5) this target architecture → (6) product decisions in `09-…` |

**Label legend**

| Label | Meaning |
|-------|---------|
| **Existing** | Verified in current code/schema |
| **Approved MVP** | Product-owner approved for initial release — **not implemented** |
| **Technically required** | Mandatory for safe implementation if/when authorized |
| **Future consideration** | Explicitly out of initial release |
| **Deferred** | Decision or feature postponed (e.g. D-COUNTER-PRICE) |

---

## 1. Document status and authorization

| Gate | State |
|------|--------|
| Product-owner decisions (initial release) | **Complete** — see §19 and `09-…` |
| Technical feasibility review | Completed — safeguards still apply; some tech prerequisites remain open |
| Implementation authorization | **Not granted** |

Until an **explicit separate implementation instruction**:

- Do not create migrations from this document.
- Do not change application code, permissions, imports, POS, or reporting.
- Existing `ProductType.non_stocked` remains the only non-inventory sellable path in the **running** system (**Existing**).

---

## 2. Executive summary

**Approved MVP (Option C — D-GO):** Introduce an **independent Service catalogue** alongside Products. Sell products, services, or both on one POS transaction with typed lines, one payment, and one receipt.

| Approved rule | Decision |
|---------------|----------|
| Store-specific Service sell price; price required before sale | D-PRICE |
| Dedicated store Service availability config (separate from price) | D-CFG |
| Service-only orders may have `warehouseId = null` | D-WH |
| Any PRODUCT line (including non-stocked) requires a warehouse | D-WH-PRODUCT |
| Only stocked PRODUCT lines affect inventory; SERVICE never does | Core boundary |
| Historical name/code snapshots at launch for both kinds | D-SNAP |
| Repeated Service selection consolidates quantity | D-CART-SVC |
| Order-level discount; category gross pre-discount; discount once; net separate | D-DISC |
| `services.read` / `services.write` separate from catalogue | D-PERM |
| Product/Service revenue split at API **and** overview | D-RPT |
| Preserve product import `service`→`non_stocked`; never auto-create Services | D-IMPORT |
| Future opt-in conversion tool only; never automatic | D-MIG |
| No duration; no Service categories in MVP | D-DUR, D-CAT |
| POS creates Service sales; counter Service **writes** deferred | D-COUNTER |
| D-COUNTER-PRICE deferred — not applicable to initial release | D-COUNTER-PRICE |

**Technically required before SERVICE writes:** shared order readers tolerate typed lines and null warehouse; DB contract makes `skuId`/`warehouseId` nullable and installs SQL-owned exclusive-reference CHECK plus partial unique indexes (§8, §16).

---

## 3. Scope and exclusions

### 3.1 Approved business boundary

- Product and Service are **independent** catalogue entities.
- Both may be sold on the same POS transaction.
- Services are **not** `non_stocked` products.
- Services do not link to consumables or products.
- Services never trigger inventory deduction, stock checks, reservations, or inventory dependencies.
- Consumables remain independently selected PRODUCT lines.
- Shared sales transaction, payment, receipt, and history infrastructure.
- Existing non-stocked products are **not** auto-converted to Services (D-MIG).

### 3.2 Initial-release in scope (**Approved MVP**)

- Independent Service catalogue (identity, lifecycle — **no** categories, **no** duration).
- Store-specific Service pricing + dedicated store availability configuration.
- POS discovery and checkout: product-only, service-only, mixed.
- Typed `SalesOrder` / `SalesOrderLine`; required snapshots.
- Warehouse rules per D-WH / D-WH-PRODUCT.
- Separate Service permissions; API + overview revenue split.
- Product import alias compatibility; no automatic Service creation from product import.
- Shared order-reader compatibility before SERVICE writes.
- Counter channel: **read** typed lines; **do not** create Service lines in MVP.

### 3.3 Explicit exclusions / future considerations

| Item | Status |
|------|--------|
| Service duration field | **Future** (D-DUR) |
| Service categories | **Future** (D-CAT) — must not share Product categories |
| Counter-order Service **creation** | **Future** (D-COUNTER) |
| Counter Service price authority | **Deferred** (D-COUNTER-PRICE) — decide before counter writes |
| Opt-in non_stocked→Service conversion tool | **Future** (D-MIG) |
| Appointments, scheduling, commissions, packages, salon mgmt | **Out of scope** |
| Service–consumable recipes / auto stock for services | **Out of scope** |
| GL, COGS, tax, eTIMS | **Out of scope** |
| POS returns/voids | **Out of scope** (absent today) |

---

## 4. Current-state baseline (**Existing**)

Summarized from `01-…` and `03-sales-transaction-…`. The running system does **not** yet implement Services.

### 4.1–4.6 Summary

- Org-owned Product + 1:1 Sku; `stocked` | `non_stocked`; `ProductStoreConfiguration`; `StoreSkuSellPrice` with composite org FKs.
- No Service model; “service-like” sellables are non_stocked Products; import aliases `service`/`digital` → `non_stocked`.
- Inventory warehouse×sku; POS/counter skip stock for non_stocked.
- `SalesOrder.warehouseId` and `SalesOrderLine.skuId` **required**; Prisma `@@unique([orderId, skuId])`; live name joins; order-level discount only.
- POS cart consolidates duplicate SKUs by quantity; idempotency hashes `{ skuId, quantity }`.
- Overview: order net = line gross − discount; top products = pre-discount gross by skuId.
- Permissions: `catalog.*`, `pos.checkout`, etc. — no `services.*`.

### 4.7 Constraint patterns already in this repo (**Existing**)

| Pattern | How this project does it |
|---------|--------------------------|
| CHECK | Hand-written SQL + schema comments (e.g. M4) |
| Partial unique indexes | Hand-written SQL (e.g. SetupSession); **not** Prisma `@@unique` |
| Prisma 6.19.3 | No `previewFeatures` for partial indexes |
| Composite org FKs | `StoreSkuSellPrice` / `ProductStoreConfiguration` |

Do **not** claim Prisma natively represents SQL CHECK or partial unique indexes in this project’s configuration.

---

## 5. Target domain architecture (**Approved MVP** + technically required)

### 5.1 Domain ownership

| Domain | Owns | Must not own |
|--------|------|--------------|
| Product catalogue | Merchandise, SKU, barcodes, PSC, stockability | Services, service pricing |
| Service catalogue | Service identity, code, description, lifecycle, store availability, store pricing | Product/SKU/barcode, warehouse, inventory, categories (MVP), duration (MVP) |
| Store config & pricing | Product + Service store enablement/prices | Inventory quantities |
| POS | Discovery, cart, typed checkout, payment, receipt, idempotency | Master-data CRUD; inventory rules |
| Sales transactions | Typed order + lines, payment, receipt | Catalogue masters; stock balances |
| Inventory | Stocked product balances/movements only | Any service identifier |

### 5.2 Option outcome

| Option | Outcome |
|--------|---------|
| A — non_stocked as services | **Rejected** for long-term service catalogue |
| B — polymorphic CatalogueItem | **Rejected** |
| C — Separate Service + typed SalesOrder lines | **Approved** (D-GO) |
| D — Separate ServiceSale header | **Rejected** |

### 5.3 Domain diagram

```mermaid
flowchart TB
  subgraph Org["Organization"]
    P[Product catalogue<br/>Product → Sku]
    S[Service catalogue<br/>Service — no category MVP]
  end

  subgraph Store["Store"]
    PSC[ProductStoreConfiguration]
    SSP[StoreSkuSellPrice]
    SSC[StoreServiceConfiguration]
    SSVC[StoreServiceSellPrice]
  end

  P --> PSC
  P --> SSP
  S --> SSC
  S --> SSVC

  subgraph POS["POS"]
    DP[Product discovery]
    DS[Service discovery]
    CO[Checkout]
  end

  PSC --> DP
  SSP --> DP
  SSC --> DS
  SSVC --> DS
  DP --> CO
  DS --> CO

  subgraph Sales["SalesOrder"]
    PL[PRODUCT → skuId]
    SL[SERVICE → serviceId]
  end

  CO --> PL
  CO --> SL

  subgraph Inv["Inventory"]
    IB[Balances / SALE]
  end

  PL -->|"stocked only"| IB
  SL -.->|"no edge"| Inv
```

---

## 6. Service data model (**Approved MVP**)

### 6.1 Entities

```text
Organization
  └── Service
        id
        organizationId
        @@unique([id, organizationId])   — composite FK target
        code                              — @@unique([organizationId, code])
        name
        description?
        status                            — active | inactive minimum
        — NO categoryId in MVP (D-CAT)
        — NO durationMinutes in MVP (D-DUR)
        createdAt, updatedAt

StoreServiceConfiguration               — D-CFG APPROVED
  organizationId, storeId, serviceId
  enabled, salesEnabled
  composite FK → Store(id, organizationId)
  composite FK → Service(id, organizationId)
  @@unique([storeId, serviceId])

StoreServiceSellPrice                   — D-PRICE APPROVED
  organizationId, storeId, serviceId
  unitPrice                             — SQL CHECK unitPrice > 0
  composite FK → Store(id, organizationId)
  composite FK → Service(id, organizationId)
  @@unique([storeId, serviceId])
```

**Must not exist on Service:** skuId, barcode, warehouseId, onHand, tracking, isPurchasable, inventory FKs, category (MVP), duration (MVP).

### 6.2 Organisation integrity (**Technically required**)

- Org-owned Service; composite uniqueness; composite FKs on store config/price (parity with StoreSkuSellPrice).
- Application authz is additional — not a substitute for DB constraints.

### 6.3 Unresolved technical: SalesOrderLine organisation FK

`SalesOrderLine.organizationId` is currently nullable (**Existing** Expand M5). Whether lines gain composite org FKs before Service work remains **open**. Until then, checkout must reject cross-org refs in application validation. **Not solved by product decisions.**

### 6.4 Lifecycle

Soft active/inactive; `SalesOrderLine.serviceId` → Service **Restrict** on delete; deactivate blocks new sales only.

---

## 7. Store configuration and pricing (**Approved MVP**)

1. **D-PRICE STORE_SPECIFIC:** `StoreServiceSellPrice` per store; missing price → reject sale.
2. **D-CFG DEDICATED_CONFIG:** `StoreServiceConfiguration` controls availability separately from price.
3. Sellable when: Service active + store config allows sales + store price exists + caller has POS/checkout authority.

---

## 8. Unified sales transaction model

### 8.1–8.2 Line shape (**Approved MVP**)

| Field | PRODUCT | SERVICE |
|-------|---------|---------|
| `lineKind` | PRODUCT | SERVICE |
| `skuId` | required | null |
| `serviceId` | null | required |
| `quantity` / `unitPrice` | required | required |
| Snapshots | **Required** (D-SNAP) | **Required** (D-SNAP) |

Exactly one catalogue reference. Order-level discount only (D-DISC).

### 8.3 Database integrity (**Technically required**)

```text
-- PROPOSED SQL (not applied): exclusive-reference CHECK
-- PRODUCT: skuId set, serviceId null; SERVICE: opposite

-- PROPOSED SQL partial uniques (not Prisma @@unique):
-- UNIQUE (orderId, skuId) WHERE skuId IS NOT NULL
-- UNIQUE (orderId, serviceId) WHERE serviceId IS NOT NULL
```

- Hand-written migrations; document in Prisma schema **comments**.
- Remove Prisma `@@unique([orderId, skuId])` when replaced by partial unique.
- Guard against `db pull` / introspection drift.
- Historical rows backfill `lineKind = PRODUCT`; never auto-reclassify as SERVICE.

### 8.4 Shared order-reader gate (**Technically required**; reinforced by D-COUNTER)

> **No SERVICE line may be written until every shared order-reading path can safely read PRODUCT, SERVICE, and mixed orders, including service-only orders with null warehouse.**

Counter Service **writes** are deferred (D-COUNTER). Counter **reads** of POS-created service/mixed orders **must not** be deferred.

**Minimum paths:** `getOrderDetail`, `getPosSaleByReceipt`, `OrderDetailView`, `PosReceipt`, `TillWorkspace`, `overview-dashboard-query`, related DTOs/warehouse fields.

### 8.5 Counter compatibility (**Approved MVP**)

- Shared typed persistence.
- POS Service sales in initial release; counter Service **creation** deferred.
- Readers/screens must support typed lines before SERVICE writes (same gate as §8.4).
- **D-COUNTER-PRICE:** DEFERRED — NOT APPLICABLE TO INITIAL RELEASE. Future recommendation (not approved): server-authoritative store-specific pricing. Must be decided before counter Service writes are authorized.

### 8.6 Cart and idempotency (**Approved MVP** — D-CART-SVC)

- Consolidate repeated Service selection by increasing quantity.
- Checkout rejects duplicate `serviceId` in one payload.
- DB: at most one SERVICE line per order per Service.
- Idempotency canonicalization: `kind` + catalogue id + quantity; stable sort without requiring `skuId`; legacy `{ skuId, quantity }` → PRODUCT during dual window.

---

## 9. POS checkout behaviour (**Approved MVP**)

### 9.1 Product-only

Existing product path; warehouse required; stocked → reserve/consume SALE; non_stocked → no inventory.

### 9.2 Service-only

Service discovery; store config + price; **no** warehouse; **no** inventory; `warehouseId = null`; snapshots; payment/receipt/idempotency as today.

### 9.3 Mixed

Both kinds; warehouse required (any PRODUCT line); inventory only for stocked PRODUCT; one transaction/payment/receipt; full rollback on failure.

### 9.4 Non-stocked products

Remain PRODUCT lines; require warehouse under D-WH-PRODUCT; no stock movements.

### 9.5 Price authority and gating

Client must not send unit prices on POS. SERVICE writes behind rollout control until Phase 6 gates pass (§16).

---

## 10. Warehouse behaviour (**Approved MVP**)

| Order content | `warehouseId` |
|---------------|---------------|
| Service-only | **null allowed** (D-WH) |
| Any PRODUCT line (stocked or non_stocked) | **required** (D-WH-PRODUCT) |
| Mixed | **required** |

Nullability lands in Phase 4 **before** SERVICE writes. Phase 3 deploys null-safe readers. Auth remains store-scoped.

---

## 11. Historical receipt integrity (**Approved MVP** — D-SNAP)

Persist at write time for every line: `lineKind`, catalogue ref, `nameSnapshot`, `codeSnapshot`, optional `unitLabelSnapshot`, plus existing `quantity` / `unitPrice`.

Receipts must not change when catalogue items are renamed, repriced, or deactivated. Money already snapshotted via `unitPrice`.

---

## 12. API boundaries (**Proposed** — not shipped)

- Service CRUD + lifecycle: `services.read` / `services.write` (D-PERM).
- Store config + store sell price routes.
- Keep `GET /api/pos/products`; add service discovery.
- Extend `POST /api/pos/checkout` with typed lines; legacy product payload during dual window; warehouse optional only for service-only.
- History/receipt: typed lines + snapshots; null-safe warehouse.
- Inventory APIs reject `serviceId`.

---

## 13. Tenancy and permissions (**Approved MVP**)

- Org-owned Service; store-scoped config/price with composite org FKs.
- **D-PERM:** `services.read` / `services.write` — separate from `catalog.*`; does not replace `pos.checkout`.
- Cross-org refs rejected server-side.

---

## 14. Import / Setup Agent (**Approved MVP**)

| Kind | Representation |
|------|----------------|
| Stocked / non-stocked product | Existing Product types |
| Independent service | `Service` entity only |

**D-IMPORT:** Preserve product CSV `service` → `non_stocked`. Product imports **never** automatically create Services. Separate Service import is a later path. Setup Agent must not invent Services via product import.

**D-MIG:** Future opt-in conversion of selected non_stocked Products only; never automatic; historical lines stay PRODUCT.

---

## 15. Reporting and discounts (**Approved MVP**)

### 15.1 Totals

Subtotal = Σ all line gross; grand total / payment = subtotal − order `discountAmount`.

### 15.2 D-DISC ORDER_LEVEL_GROSS

| Metric | Rule |
|--------|------|
| Product gross | Σ PRODUCT line extensions (pre-discount) |
| Service gross | Σ SERVICE line extensions (pre-discount) |
| Discount | Once at order level |
| Net collected | Order/payment level (separate from category gross) |
| Forbidden | Allocating full discount into both category nets; inventing allocation formula in MVP |

### 15.3 D-RPT API_AND_OVERVIEW

- Separate Product and Service revenue via reporting API **and** dashboard/overview at launch.
- Product-only reports/leaderboards **exclude** SERVICE lines.
- Mixed tickets counted once at payment/order level.

---

## 16. Migration and deployment sequencing (**Technically required**)

Logical sequence — **not** authorization to execute. Feature-flag (or equivalent) availability remains an **implementation prerequisite** (UNVERIFIED in-repo).

| Phase | Content | SERVICE writes |
|-------|---------|----------------|
| 1 DB expansion | Service tables (no category); lineKind; nullable serviceId; **snapshot columns** (D-SNAP); skuId/warehouseId still required | Disabled |
| 2 Backfill | Existing lines → PRODUCT | Disabled |
| 3 Compatible readers | §8.4 paths + null warehouse DTOs | Disabled |
| 4 DB contract | Nullable skuId & warehouseId; drop full unique; SQL partial uniques + CHECK | Disabled |
| 5 Typed checkout deploy | Discovery, cart consolidate, idempotency; writes gated | Gated off |
| 6 SERVICE enablement | After 3–5 verified + tests | **Enabled** |
| 7 Harden | Legacy payload retirement when safe | — |

Service catalogue API/UI (CRUD, config, price, `services.*`) may proceed after Phase 1 without enabling till SERVICE writes.  
**Do not enable SERVICE writes before Phases 3 and 4.**

Counter Service writes: **not** in this sequence’s MVP enablement (D-COUNTER).

---

## 17. Testing and acceptance (**Proposed**)

Must prove SERVICE lines never cause inventory operations; readers ready before writes; D-CART-SVC / D-DISC / D-SNAP / warehouse rules; `services.*` auth; overview + API revenue split; product import does not create Services; Phase 3–4 before Phase 6.

---

## 18. Phased implementation plan (**Proposed** — do not execute)

| Phase | Scope | Notes |
|-------|-------|-------|
| 0 | Confirm implementation authorization (separate instruction) | Product decisions already settled |
| 1–2 | DB expansion + backfill + snapshots | No SERVICE sales |
| 3 | Shared readers | Hard gate |
| 4 | Nullable sku/warehouse + SQL constraints | Before any SERVICE write |
| 5a | Service catalogue API/UI + store config/price + `services.*` | No till SERVICE writes yet |
| 5 | Typed POS checkout (gated) | D-CART-SVC, D-WH |
| 6 | Enable SERVICE writes | After gates |
| 5r | API + overview revenue split | D-RPT, D-DISC |
| — | Counter Service writes | **Deferred** (D-COUNTER) |
| 6i | Separate Service import (later) | Alias preserved (D-IMPORT) |
| 7 | Harden / legacy retirement | — |

Do not ship a UI-only “Services” tab backed by `non_stocked` products.

---

## 19. Decision register (reconciled)

| ID | Outcome | Status |
|----|---------|--------|
| D-GO | Option C — independent Service catalogue | **APPROVED** |
| D-PRICE | STORE_SPECIFIC | **APPROVED** |
| D-CFG | DEDICATED_CONFIG | **APPROVED** |
| D-WH | NULL_FOR_SERVICE_ONLY | **APPROVED** |
| D-WH-PRODUCT | ANY_PRODUCT | **APPROVED** |
| D-SNAP | REQUIRED_AT_LAUNCH | **APPROVED** |
| D-CART-SVC | CONSOLIDATE | **APPROVED** |
| D-DISC | ORDER_LEVEL_GROSS | **APPROVED** |
| D-PERM | SEPARATE_PERMISSIONS (`services.read` / `services.write`) | **APPROVED** |
| D-RPT | API_AND_OVERVIEW | **APPROVED** |
| D-IMPORT | PRESERVE_ALIAS | **APPROVED** |
| D-MIG | FUTURE_OPT_IN | **APPROVED** |
| D-DUR | DEFER (no duration in MVP) | **APPROVED** |
| D-CAT | NO_CATEGORIES_MVP | **APPROVED** |
| D-COUNTER | POS_FIRST | **APPROVED** |
| D-COUNTER-PRICE | — | **DEFERRED — NOT APPLICABLE TO INITIAL RELEASE** |

**Unresolved product-owner decisions for initial release:** none.  
**Implementation authorization:** not granted by this register.

**Technically required** (if implementation is authorized): typed lines; SQL CHECK + partial uniques; composite org FKs on store service config/price; §8.4 reader gate; §16 Phase 4 before Phase 6; inventory skip by `lineKind`; dual checkout payload window.

---

## 20. Risks and assumptions

| Risk | Mitigation |
|------|------------|
| SERVICE writes before readers / Phase 4 | Hard gates |
| Prisma reintroduces full `(orderId, skuId)` unique | SQL-owned partials; schema comments |
| Null warehouse breaks UI | Phase 3 before Phase 6 |
| Discount double-count in category nets | D-DISC |
| Product import creates “services” as products | D-IMPORT documentation + later Service import |
| Feature-flag missing | Implementation prerequisite / staged deploy |
| Treating approvals as implement-now | Authorization boundary §1 |

Assumptions: `non_stocked` products remain; hand-written SQL migrations remain acceptable; rollout control available before Phase 6.

---

## 21. Evidence references

| Document | Role |
|----------|------|
| `01`–`03`, `04-pos-mixed-sale`, `05`–`07` | Historical audits/proposals — superseded for **decisions and MVP scope** by this file + `09-…` |
| `08-technical-feasibility-validation.md` | Technical safeguards and open tech prerequisites |
| `09-product-owner-decision-brief.md` | Authoritative product decision outcomes |
| **This file** | Approved MVP scope + proposed technical architecture |

Implementation anchors unchanged: `prisma/schema.prisma`, `server/pos/*`, `server/orders/*`, `components/pos/*`, `components/orders/*`, `server/overview/*`, `lib/catalogue/import-mapping.ts`, M4 / SetupSession migrations.

---

## 22. Revision history

| Date | Change |
|------|--------|
| 2026-11-06 | Initial consolidated specification (decisions pending). |
| 2026-11-06 | Technical validation amendments incorporated; sequencing corrected; decisions still pending. |
| 2026-11-06 | **Product-owner reconciliation:** initial-release decisions recorded as approved; D-COUNTER-PRICE deferred; MVP scope (no categories/duration; POS-first; store price + dedicated config; snapshots; consolidate cart; order-level discount reporting; separate permissions; API+overview reporting; import alias preserved). Status updated: product decisions approved; **implementation not authorized**. Technical safeguards retained. |

---

*Proposed target architecture only. Product decisions for the initial release are approved. Implementation is not authorized by this document. No application code, schema, or migrations were modified to produce this revision.*
