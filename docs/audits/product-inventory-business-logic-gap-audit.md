# CounterStock — Product & Inventory Business Logic Gap Audit

**Audit date:** 2026-11-07  
**Reference document:** `docs/modules/bkg-stock-inventory-module-overview.md` (*Enterprise Inventory Module Specification: Architecture & Core Business Logic*)  
**Audit type:** Read-only assessment of existing implementation (source code + automated tests). No production data access. No code, schema, migration, test, or architecture-doc modifications.

---

## Audit baseline (repository state)

| Item | Value |
|---|---|
| Branch | `main` |
| HEAD | `4cb0261966b2560098bbf8909fd1a6dae22c799b` (matches stated baseline) |
| Working tree | **Dirty** — unrelated in-progress work present (Setup Agent, Service catalogue Phase 1 schema/migration/permissions, navigation, POS/order/transfer test touch-ups). **Not discarded, stashed, committed, or applied.** |
| Migrations | **Not applied** by this audit |
| Scope note | Inventory findings are grounded in committed Product/Inventory code on `main` and existing inventory/purchasing/POS/order paths. Uncommitted Service Phase 1 foundation is acknowledged but **out of audit scope** except where it does not change Product inventory behaviour. Independent Service catalogue remains separate; Product CSV alias `service` → `non_stocked` is preserved. |

---

## Part 1 — Executive assessment

### What CounterStock already does well

CounterStock already has a **credible retail/wholesale inventory core**, not a stub:

1. **Central stock mutation engine** — `applyStockChange` and `consumeReservedStock` lock `InventoryBalance` (`FOR UPDATE`), reject negative on-hand, enforce `reserved ≤ onHand`, and append `StockMovement` rows with before/after snapshots in the same transaction (`server/inventory/apply-stock-change.ts`, `server/inventory/reserve-stock.ts`; DB CHECKs in M10).
2. **Reservation model for sales** — Counter orders reserve on confirm and consume on fulfil; POS reserve+consume in one checkout transaction; concurrent oversell is covered by Postgres integration tests (`inventory-invariant.postgres.test.ts`).
3. **Honest stock lifecycle** — Opening stock required before receive/adjust/sale for a warehouse×SKU; product commitment gates + physical gates separate “new work” from “execution of committed work”.
4. **Stocked vs non-stocked** — Non-stocked products bypass stock movements on POS, counter, PO receive, and transfers (physical gate + caller skips).
5. **Quantity mode (discrete/measured)** — Enforced at sale/receive/adjust/transfer boundaries with safe measured→discrete blocking when fractional balances or open lines exist. This is **not** multi-UOM conversion.
6. **Same-store transfers with in-transit status** — Ship posts `TRANSFER_OUT`, receive posts `TRANSFER_IN`, cancel restocks source; warehouses must share a store.
7. **Purchase orders with partial receipts** — Ordering does not mutate stock; receiving creates `PurchaseReceipt` + `RECEIPT` movements; concurrent over-receive refused under PO lock.
8. **Tenancy & permissions** — Store-scoped `stock.read` / `stock.write`; SKU org matching on mutation context; catalogue composite FKs for prices/configs.
9. **Sales line commercial snapshots** — `nameSnapshot` / `codeSnapshot` / `unitLabelSnapshot` + `unitPrice` on `SalesOrderLine` preserve sell-side history when products are renamed.

### Architecture suitability for expansion

The grain **Warehouse × Sku** with append-only movements and a single mutation API is a **sound foundation** for further retail/wholesale inventory expansion. It is **not** yet an ERPNext-class perpetual valuation / multi-UOM / bin / batch system — and it should not be judged as failed for that reason.

Expansion is appropriate **after** hardening a small set of correctness gaps (opening uniqueness, valuation honesty, returns absence, reporting depth), not after a greenfield rewrite.

### Most important correctness / business-logic gaps

| # | Gap | Severity |
|---|---|---|
| 1 | Opening stock uniqueness is application-only (no DB unique partial index) — concurrent openings can double stock | **CRITICAL** |
| 2 | No inventory valuation / COGS on movements — purchase `unitCost` is commercial PO data + hub “last received cost” display only | **HIGH** (financial integrity) |
| 3 | No customer sales returns / voids that restock with original linkage | **HIGH** (ops) |
| 4 | Cancelled partially-received POs leave received stock in place with no supplier-return path | **HIGH** (ops / purchasing integrity) |
| 5 | `trackingPolicy` (`lot` / `serial`) is stored and accepted on products but **not enforced** on any stock movement | **MEDIUM** (misleading completeness) |
| 6 | Projected / replenishment qty is **on-hand vs reorderPoint only** — ignores reserved nuance in alerts, ordered qty, in-transit | **MEDIUM** |
| 7 | In-transit stock is a transfer status, not a transit warehouse balance — org totals drop between ship and receive | **MEDIUM** (reporting honesty) |
| 8 | `InventoryBalance.organizationId` / `StockMovement.organizationId` remain nullable pending Release 2 contract | **MEDIUM** (integrity hardening) |

### Ready for next implementation phase?

**Conditionally yes** for a correctness/hardening + retail ops phase — **not** for ERP accounting, FIFO/moving-average engines, bin logistics, or manufacturing.

Recommended immediate next phase: **Inventory Engine Reliability + Returns Foundations**, preserving the current engine, quantity modes, stocked/non-stocked split, Service catalogue independence, and `service`→`non_stocked` import alias.

---

## Part 2 — Existing implementation map

### A. Product master & classification

| Layer | Evidence |
|---|---|
| Models | `Product`, `Sku`, `Category` (parent tree), `ProductBarcode`, `ProductStoreConfiguration`, `StoreSkuSellPrice` — `prisma/schema.prisma` |
| Enums | `ProductType` (`stocked` \| `non_stocked`), `ProductStatus`, `QuantityMode`, `TrackingPolicy` |
| Services | `server/catalogue/product-service.ts`, `product-lifecycle-service.ts`, `product-open-work.ts`, `commitment-eligibility.ts`, `quantity-policy.ts`, `store-config-service.ts` |
| Import | `lib/catalogue/import-mapping.ts` (`service`/`digital` → `non_stocked`); `app/api/catalogue/products/import/**` |
| APIs | `app/api/catalogue/products/**` |
| Tests | `product-service.test.ts`, `catalogue-domain.test.ts`, `product-open-work.test.ts`, `product-lifecycle.postgres.test.ts`, `commitment-eligibility.postgres.test.ts` |

### B. Units / quantity semantics

| Layer | Evidence |
|---|---|
| Schema | `Product.quantityMode`, `Product.unitLabel` (label only; comment: “No conversion”) |
| Policy | `server/catalogue/quantity-policy.ts` |
| Call sites | POS, orders, PO receive, adjustments, transfers |

### C. Warehouses & balances

| Layer | Evidence |
|---|---|
| Models | `Warehouse` (`WarehouseType`: main/satellite/transit/other), `InventoryBalance`, `StockMovement` |
| Services | `server/inventory/warehouse-service.ts`, `inventory-balance-queries.ts`, `inventory-queries.ts` |
| Constraints | `@@unique([warehouseId, skuId])`; M10 CHECKs on reserved/on-hand |

### D. Inventory engine

| Function | File | Role |
|---|---|---|
| `lockInventoryBalance` | `reserve-stock.ts` | Upsert 0/0 + `FOR UPDATE` |
| `reserveQuantity` / `releaseReservedQuantity` | `reserve-stock.ts` | Soft commitment |
| `consumeReservedStock` | `reserve-stock.ts` | Atomic on-hand + reserved decrement + `SALE` movement |
| `applyStockChange` | `apply-stock-change.ts` | Opening/receipt/adjust/transfer deltas |
| Commands | `inventory-commands.ts` | Opening, receive, adjust (+ gates) |
| Transfers | `transfer-commands.ts` | DRAFT → IN_TRANSIT → COMPLETED / CANCELLED |
| Document locks | `document-lock.ts` | Transfer / related locking helpers |

**Callers:** `pos-checkout.ts`, `order-commands.ts`, `purchase-order-commands.ts` (`receiveStockInTx`), `transfer-commands.ts`, inventory APIs.

**Tests:** `apply-stock-change.test.ts`, `inventory-commands*.ts`, `inventory-invariant.postgres.test.ts`, `transfer-commands.test.ts`, POS/order/purchasing command tests.

### E. Procurement

| Layer | Evidence |
|---|---|
| Models | `Supplier`, `PurchaseOrder`, `PurchaseOrderLine` (`unitCost`), `PurchaseReceipt`, `PurchaseReceiptLine` |
| Commands | `server/purchasing/purchase-order-commands.ts` |
| APIs | `app/api/purchasing/**` |
| Docs | `docs/PURCHASING_PHASE1.md` |

### F. Sales / POS

| Layer | Evidence |
|---|---|
| Models | `SalesOrder`, `SalesOrderLine` (snapshots), `SalesChannel` POS \| COUNTER_ORDER |
| Counter | `order-commands.ts` — DRAFT → CONFIRMED (reserve) → FULFILLED (consume) / CANCELLED (release) |
| POS | `pos-checkout.ts` — single txn create FULFILLED + reserve + consume; idempotency key |
| APIs | `app/api/pos/**`, orders routes under workspace APIs |

### G. Reporting / UI

| Layer | Evidence |
|---|---|
| Balance/list queries | `inventory-balance-queries.ts` (incl. low-stock via `reorderPoint`) |
| Product hub | `product-hub-query.ts` (on-hand/reserved/available, last received cost, open PO count, movements) |
| Overview | `overview-dashboard-query.ts` |
| UI | `components/inventory/**`, Product Hub |
| Domain docs (context only) | `docs/INVENTORY_PHASE1.md`, `docs/INVENTORY_TRANSFERS.md`, `docs/inventory-management.md` |

---

## Part 3 — Business logic coverage matrix

Classification key: **IMPLEMENTED** | **PARTIALLY IMPLEMENTED** | **IMPLEMENTED WITH RISK** | **MISSING** | **UNVERIFIED** | **FUTURE CAPABILITY** | **NOT APPLICABLE**

### A. Product Master and Classification

| Expected (reference §1) | Actual behaviour | Classification | Evidence | Missing rules / consequences | Priority |
|---|---|---|---|---|---|
| Unique item/SKU code | Org-unique `Sku.code` (`@@unique([organizationId, code])`); one SKU per product | **IMPLEMENTED** | `prisma/schema.prisma` Sku | Concurrent import races rely on unique constraint — generally OK | — |
| Names, description, lifecycle | Full `ProductStatus` lifecycle with open-work blockers for archive; metadata edit gated | **IMPLEMENTED** | `product-lifecycle-service.ts`, `product-open-work.ts` | — | — |
| Hierarchical item groups | `Category` parent tree org-scoped | **PARTIALLY IMPLEMENTED** | schema Category | No deep ERP accounting defaults on groups; fine for retail | LOW / Future |
| Org / store boundaries | Product org-owned; store enablement via PSC; prices composite FK | **IMPLEMENTED** | PSC, `StoreSkuSellPrice`, commitment eligibility | — | — |
| Stocked vs non-stocked | `ProductType`; `isStockable` derived + DB CHECK M8b; physical gate blocks non-stocked | **IMPLEMENTED** | schema, `assertPhysicalMutationAllowed`, callers | Preserve independent Service catalogue; do not merge | — |
| Safe enable/disable stock tracking | Type change blocked when on-hand/reserved/open committed docs exist | **IMPLEMENTED** | `typeChangeBlockers` | Historical movements remain after type flips once stock cleared — ledger history of a now-non-stocked SKU can exist | MEDIUM |
| Purchasing / selling flags | `isSellable` / `isPurchasable` + PSC sales/purchasing enabled | **IMPLEMENTED** | Product + PSC + commitment | — | — |
| Default / store pricing | `StoreSkuSellPrice` current price only (not history table) | **PARTIALLY IMPLEMENTED** | schema comment | Sell history on order lines; no price-list history | LOW |
| Archival preserves history | Soft lifecycle; sales snapshots; SKU restrict deletes | **IMPLEMENTED** | SalesOrderLine snapshots; Restrict FKs | Movements lack name snapshots | LOW |
| Duplicate via import / concurrency | SKU unique; import mapping aliases | **IMPLEMENTED WITH RISK** | import-mapping + DB unique | Application-level duplicate checks + DB unique; partial import recovery depends on import service design | MEDIUM |
| Import alias `service`→`non_stocked` | Present; PO-approved preserve | **IMPLEMENTED** | `lib/catalogue/import-mapping.ts` | Must not auto-create Services | — |
| `trackingPolicy` lot/serial | Acceptable on create/update for stocked; forced `none` for non-stocked | **IMPLEMENTED WITH RISK** | catalogue-domain tests; **no engine enforcement** | Operators may believe lots/serials are tracked | HIGH (honesty) |

### B. Units of Measure and Quantity Semantics

| Expected | Actual | Classification | Evidence | Notes | Priority |
|---|---|---|---|---|---|
| Discrete vs measured | Enforced | **IMPLEMENTED** | `quantity-policy.ts` + invariant tests | — | — |
| Decimal precision (4 dp) | Decimal(18,4) + rounding checks | **IMPLEMENTED** | schema + engine qtyOk | — | — |
| Unit labels | `unitLabel` display only | **IMPLEMENTED** | Product.unitLabel | — | — |
| Purchase UOM ≠ sell UOM with conversion table | **Absent** — sell unit aligned with stock unit (schema comment) | **MISSING** as multi-UOM; **NOT APPLICABLE** as current design intent | schema Product | Do not confuse with quantityMode | Future enterprise / PO decision |
| Conversion on every movement | N/A — no conversion factors | **MISSING** | — | — | Future |
| Safe mode change after transactions | measured→discrete blocked if fractional balances/open lines; discrete→measured allowed | **IMPLEMENTED** | `product-service.ts` | Changing `unitLabel` after history is cosmetic only | — |

**Verdict:** Quantity mode ≠ multi-UOM. CounterStock correctly implements the former and does **not** implement the latter.

### C. Warehouse and Stock Location Management

| Expected | Actual | Classification | Evidence | Priority |
|---|---|---|---|---|
| Store→warehouse | Warehouse belongs to Store; multiple warehouses per store allowed (`@@unique([storeId, name])`) | **IMPLEMENTED** | Warehouse model | — |
| Org isolation | Mutations load SKU in warehouse’s org; balances store-scoped via warehouse | **PARTIALLY IMPLEMENTED** | `loadMutationContext`; nullable `organizationId` on balance/movement | MEDIUM foundation |
| Multiple WH per store | Supported | **IMPLEMENTED** | schema + transfers | — |
| Source/dest validation | Same store required; active warehouse required | **IMPLEMENTED** | `transfer-commands.ts` `TRANSFER_CROSS_STORE` | — |
| Activation / archival | Soft deactivate; mutations blocked when inactive | **IMPLEMENTED** | `warehouse-service.ts`, physical gate | — |
| Parent-child WH hierarchy / bins | Flat warehouses; `WarehouseType` includes `transit` but unused as hierarchy | **MISSING** / **FUTURE** | schema — no parentId on Warehouse | Not justified for current retail without customer need |
| Independent balances per WH | Yes | **IMPLEMENTED** | InventoryBalance unique | — |
| Transfers preserve org total | Only after receive; during IN_TRANSIT qty is off source and not yet on dest | **PARTIALLY IMPLEMENTED** | ship/receive/cancel | MEDIUM reporting |

### D. Inventory Movement Engine and Stock Ledger

| Expected | Actual | Classification | Evidence | Priority |
|---|---|---|---|---|
| Events create movements | Opening, receipt, adjustment, transfer out/in, sale | **IMPLEMENTED** | `StockMovementType` enum + callers | — |
| Every physical change recorded | Core paths go through apply/consume | **IMPLEMENTED** | engine + commands | Bypass via raw SQL only outside app |
| Reconstruct balances from movements | Before/after snapshots; **authority is balance row**, not recomputed from ledger | **PARTIALLY IMPLEMENTED** | schema comments; no rebuild job found | MEDIUM |
| Immutable movements | Append-only by API design; Prisma allows delete (tests use deleteMany) | **IMPLEMENTED WITH RISK** | no update API; no DB revoke of UPDATE/DELETE | MEDIUM |
| Reversals | Transfer cancel restocks; order cancel releases reserve; **no sale return movement type** | **PARTIALLY IMPLEMENTED** | transfer cancel; order cancel; no RETURN type | HIGH |
| Duplicate movement prevention | Opening: app check only; POS: idempotency; PO: line remaining qty + lock | **IMPLEMENTED WITH RISK** | opening race; POS strong | CRITICAL (opening) |
| Concurrent oversell prevention | Row locks + tests | **IMPLEMENTED** | invariant postgres tests 14–17 | — |
| Atomic parent + stock | POS order+stock one txn; fulfil/confirm one txn; PO receipt+stock one txn; transfer ship/receive one txn | **IMPLEMENTED** | respective commands | — |
| Negative stock | Prohibited | **IMPLEMENTED** | applyStockChange + CHECKs | — |
| Source document refs | `referenceType` / `referenceId` used (sale, purchase_receipt, transfer, import) | **IMPLEMENTED** | callers | Soft refs (strings), not FKs |
| Historical position as-of date | No as-of reconstruction API found | **MISSING** | — | Future / reporting |

### E. Inventory Valuation and Costing

| Expected | Actual | Classification | Evidence | Priority |
|---|---|---|---|---|
| FIFO / moving average / serial actual | **None** on ledger | **MISSING** | StockMovement has no unit/value fields | Required before ERP/accounting |
| Latest purchase cost | Hub shows **last received PO line unitCost** (display) | **PARTIALLY IMPLEMENTED** | `product-hub-query.ts` | Not warehouse-level valuation | MEDIUM |
| Cost on Product / WH | No product valuation rate; cost only on `PurchaseOrderLine` | **MISSING** as inventory asset | schema | — |
| Outgoing COGS at sale | Sales lines store **sell** price only | **MISSING** | SalesOrderLine | HIGH before financial claims |
| Returns restore original cost | No returns | **MISSING** | — | — |
| Opening valuation | Opening qty only — **no opening value** | **MISSING** | `initializeOpeningStock` | HIGH for valued inventory |
| Adjustments affect inventory value | Qty only | **MISSING** value dimension | adjustStock | — |
| Perpetual GL sync | No Chart of Accounts / GLE | **NOT APPLICABLE** today; **FUTURE** for ERP | reference §2 | Required before ERP/accounting |
| Financial rounding | Money helpers on POS; inventory Decimal(18,4) | **PARTIALLY IMPLEMENTED** | POS roundMoney vs inventory | LOW |

**Do not claim perpetual inventory accounting.** Smallest future corrective for “cost awareness” would be: store optional `unitCost`/`valueDelta` on movements and opening value — still short of FIFO/MA.

### F. Procurement and Goods Receiving

| Expected | Actual | Classification | Evidence | Priority |
|---|---|---|---|---|
| Purchase Orders | Full DRAFT→ORDERED→PARTIALLY_RECEIVED→RECEIVED/CANCELLED | **IMPLEMENTED** | purchase-order-commands | — |
| Partial receipts | Supported with cumulative remaining checks | **IMPLEMENTED** | receivePurchaseOrder + tests | — |
| GRN / Purchase Receipt | `PurchaseReceipt` + lines; stock via `receiveStockInTx` | **IMPLEMENTED** | schema + commands | — |
| Receive against order | Yes | **IMPLEMENTED** | — | — |
| Receive without order | Ad-hoc `receiveStock` / inventory receipts API (requires opening) | **IMPLEMENTED** | inventory-commands + `/api/inventory/receipts` | — |
| Over-receipt tolerance | Hard cap at remaining ordered qty (`OVER_RECEIVE`) | **PARTIALLY IMPLEMENTED** | no % tolerance setting | LOW / Future |
| Supplier + warehouse validation | Present; warehouse store must match PO store | **IMPLEMENTED** | receive path | — |
| Accepted vs rejected qty | Not modelled | **MISSING** / **FUTURE** | — | Enterprise |
| Supplier returns | Absent | **MISSING** | cancel after partial does not reverse stock (explicit test) | HIGH |
| Purchase invoice matching / SRNB | Absent | **MISSING** / **FUTURE** | — | Before ERP/accounting |
| Landed cost | Absent | **FUTURE CAPABILITY** | reference §3 | Not currently justified |

### G. Sales Fulfilment and Inventory Deduction

| Expected | Actual | Classification | Evidence | Priority |
|---|---|---|---|---|
| POS checkout deduction | Atomic FULFILLED + SALE movement | **IMPLEMENTED** | pos-checkout.ts | — |
| Sales orders lifecycle | Counter DRAFT/CONFIRM/FULFIL/CANCEL | **IMPLEMENTED** | order-commands.ts | Direct POS model + light counter lifecycle — not Delivery Note |
| Reservation timing | Confirm = reserve; POS = reserve then consume same txn | **IMPLEMENTED** | — | — |
| Double commit prevention | Available stock check under lock | **IMPLEMENTED** | reserveQuantity + tests | — |
| Partial fulfilment | Not supported — whole order fulfil | **MISSING** | fulfillOrder all lines | MEDIUM wholesale |
| Order qty vs fulfilled qty columns | No separate fulfilled qty — status is binary | **MISSING** | SalesOrderLine.quantity only | MEDIUM |
| Non-stocked bypass | Skip reserve/consume | **IMPLEMENTED** | POS/orders | — |
| Snapshots of product at sale | Name/code/unit/price | **PARTIALLY IMPLEMENTED** | no cost snapshot | HIGH for margin history |
| Delivery Note / pick / pack | Absent | **FUTURE** / **NOT APPLICABLE** now | reference §3 | — |
| Idempotent POS retry | Key + payload hash | **IMPLEMENTED** | pos-idempotency + postgres tests | — |

### H. Inter-Warehouse Transfers

| Expected | Actual | Classification | Evidence | Priority |
|---|---|---|---|---|
| Create / ship / receive / cancel | Yes | **IMPLEMENTED** | transfer-commands.ts | — |
| Source availability | Available (= onHand−reserved) at ship | **IMPLEMENTED** | shipTransfer | — |
| Same-store only | Enforced | **IMPLEMENTED** | TRANSFER_CROSS_STORE | Cross-store = future PO decision |
| Atomic ship / receive steps | Each step atomic; two-step lifecycle | **IMPLEMENTED** | — | — |
| In-transit stock as balance | Status IN_TRANSIT; **no transit WH balance** | **PARTIALLY IMPLEMENTED** | WarehouseType.transit unused in logic | MEDIUM |
| Partial receipt of transfer | All shipped lines received together | **MISSING** partial | receiveTransfer | LOW |
| Quantity mode on transfers | Enforced | **IMPLEMENTED** | assertLineQuantitiesForProductModes | — |
| Destination opening required | Yes before TRANSFER_IN | **IMPLEMENTED** | assertOpeningExists | Operational friction — document for PO |

### I. Returns, Adjustments, Reconciliation

| Expected | Actual | Classification | Evidence | Priority |
|---|---|---|---|---|
| Customer sales returns | No return/void stock path | **MISSING** | no RETURN movement; cancel blocked after FULFILLED | CRITICAL/HIGH ops |
| Supplier returns | Missing | **MISSING** | — | HIGH |
| Partial returns / damaged disposition | Missing | **MISSING** / **FUTURE** | — | — |
| Cost restoration | N/A without valuation | **MISSING** | — | — |
| Stock adjustments | Delta and setTo with reason codes | **IMPLEMENTED** | adjustStock + StockAdjustmentReason | — |
| Formal stock reconciliation document | Adjustments only — no recon lock / posting date freeze | **PARTIALLY IMPLEMENTED** | — | Future before ERP |
| Opening stock import | Inventory import opening/receipt modes | **IMPLEMENTED** | inventory-import-service | Opening value still missing |
| Backdated transactions / freeze | No posting date; `createdAt=now` | **MISSING** | — | Future / accounting |
| Unauthorized historical change prevention | Role `stock.write`; no period freeze | **PARTIALLY IMPLEMENTED** | RBAC only | MEDIUM |

### J. Inventory Planning and Replenishment

| Expected projected model | Actual | Classification | Evidence | Priority |
|---|---|---|---|---|
| Actual qty | `quantityOnHand` | **IMPLEMENTED** | InventoryBalance | — |
| Reserved qty | `quantityReserved`; hub shows available | **PARTIALLY IMPLEMENTED** | low-stock uses **onHand ≤ reorderPoint**, not available | MEDIUM |
| Ordered qty (open PO) | Counted on hub, **not** in projected formula | **PARTIALLY IMPLEMENTED** | product-hub openPurchaseOrderCount | MEDIUM |
| In transit | Transfer status exists; not in projected qty | **MISSING** in planning math | — | MEDIUM |
| Requested / planned qty | Absent | **MISSING** / **FUTURE** | — | — |
| Reorder point / qty fields | On PSC; reorder qty display/config | **PARTIALLY IMPLEMENTED** | used as hint, not auto PO | LOW |
| Lead times | Absent | **MISSING** | — | Future |
| Auto purchase suggestions | Absent | **MISSING** / **FUTURE** | — | — |
| Low-stock alerts | onHand vs reorderPoint | **PARTIALLY IMPLEMENTED** | inventory-balance-queries `stockStatus` | Do not call this a replenishment engine |

### K. Advanced Warehouse Operations

| Capability | Classification | Roadmap |
|---|---|---|
| Bin / rack locations | **MISSING** → **FUTURE CAPABILITY** / **NOT APPLICABLE** now | Enterprise-only unless customer warehouse ops demand |
| Put-away / capacity | **MISSING** → **FUTURE** | Enterprise |
| Pick lists / packing slips | **MISSING** → **FUTURE** | Wholesale fulfilment phase |
| Batch / lot / serial / expiry | Schema flag only → **MISSING** enforcement → **FUTURE** | Only if regulated goods customers require |
| QI / rejected WH | **MISSING** → **FUTURE** / enterprise | — |
| WIP / subcontractor WH | **NOT APPLICABLE** now | Manufacturing — not justified |
| Manufacturing / BOM / repack | **NOT APPLICABLE** now | — |

### L. Reporting, Auditability, Data Integrity

| Expected | Actual | Classification | Evidence | Priority |
|---|---|---|---|---|
| Balance by product × warehouse | Yes | **IMPLEMENTED** | inventory APIs + UI | — |
| Opening/inward/outward/closing report | Movement list exists; no formal period report | **PARTIALLY IMPLEMENTED** | movements API | MEDIUM |
| Movement history | Yes with refs | **IMPLEMENTED** | `/api/inventory/[id]/movements` | — |
| Stock valuation report | No | **MISSING** | — | Before accounting claims |
| Purchase/sales trends | Sales/PO queries exist at product hub level | **PARTIALLY IMPLEMENTED** | hub / overview | LOW |
| Low-stock report | Yes (simple) | **PARTIALLY IMPLEMENTED** | — | — |
| Reserved / available | Yes on hub/detail | **IMPLEMENTED** | — | — |
| Projected quantities | No | **MISSING** | — | MEDIUM |
| Trace displayed figure → transactions | Movements + refs; balance is authoritative | **PARTIALLY IMPLEMENTED** | if balance diverges from sum(deltas), no auto-detect job found | MEDIUM |
| Batch/serial history | N/A | **MISSING** | — | Future |

### Cross-cutting

| Concern | Classification | Evidence | Priority |
|---|---|---|---|
| Org isolation of products/stock | **IMPLEMENTED** with residual nullable org columns | loadMutationContext; composite catalogue FKs; M5 expand | MEDIUM foundation |
| Cross-store transfer only via supported workflows | **IMPLEMENTED** (blocked) | TRANSFER_CROSS_STORE | — |
| Concurrency safety | **IMPLEMENTED** for sales/PO/adjust; **RISK** on opening uniqueness | invariant tests vs opening findFirst | CRITICAL |
| Historical integrity on rename | **PARTIALLY IMPLEMENTED** | sales snapshots; movements lack name/cost | MEDIUM |
| Import rules parity | **PARTIALLY IMPLEMENTED** | catalogue + inventory import services | MEDIUM |
| Permissions on adjustments | **IMPLEMENTED** | `stock.write` | Consider stronger role for DATA_FIX — PO decision |
| Actor/timestamp/reason on adjustments | **IMPLEMENTED** | createdById, reasonCode, notes | — |

---

## Part 4 — Critical scenarios and failure analysis

| # | Scenario | Actual behaviour (code/tests) | Safeguard adequate? |
|---|---|---|---|
| 1 | Checkout reduces stock but fails before order save | POS creates order **then** reserve/consume in **same** interactive transaction — failure rolls back both | **Yes** |
| 2 | Order saved but stock deduction fails | Same txn — order not committed if consume fails | **Yes** for POS; counter fulfil updates status after consume in same txn | **Yes** |
| 3 | Request retried after timeout | POS: idempotency key + payload hash replay | **Yes** for POS. Opening/receive/adjust/transfer/PO receive: **no** general idempotency keys → retry can double if first succeeded after client timeout | **Partial** — **HIGH** for non-POS writes |
| 4 | Two cashiers sell last unit | Balance `FOR UPDATE`; one `INSUFFICIENT_STOCK` | **Yes** (tested) |
| 5 | Transfer deducts source then fails before destination | Two-phase by design: ship commits OUT; receive later IN. Cancel in-transit restocks source. Mid-failure inside ship txn rolls back | **Yes** for atomicity per step; **org total dips** while IN_TRANSIT (by design) |
| 6 | Cancel after stock moved (fulfilled sale) | Cancel only DRAFT/CONFIRMED — **cannot** cancel FULFILLED; no return API | **Gap** — stock permanently reduced without reverse path |
| 7 | Concurrent opening stock twice | Both txns can pass `findFirst` OPENING check before insert; no unique index on (warehouse, sku, OPENING_STOCK) | **No** — **CRITICAL** |
| 8 | Concurrent PO receive over remaining | PO row lock + remaining math; one `OVER_RECEIVE` | **Yes** (tested) |
| 9 | Fulfil vs cancel race | Document lock + reserved checks; exactly one wins | **Yes** (tested) |
| 10 | Adjust below reserved | `INSUFFICIENT_AVAILABLE` | **Yes** |
| 11 | Non-stocked on PO receive | Receipt line recorded; **no** stock movement | **Yes** (D-2) |
| 12 | Type flip stocked→non_stocked with on-hand | Blocked (`ON_HAND_STOCK`) | **Yes** |
| 13 | PO cancel after partial receive | Status CANCELLED; **stock not reversed** | Documented behaviour — **ops risk** without supplier return |

---

## Part 5 — Prioritized gap register

### Immediate correctness (foundation before expansion)

| ID | Gap | Severity | Roadmap category |
|---|---|---|---|
| G1 | DB-enforce single `OPENING_STOCK` per warehouse×SKU (partial unique index) + align import | CRITICAL | Foundation required |
| G2 | Idempotency (or replay-safe semantics) for opening/receive/adjust/ship/receive-transfer | HIGH | Foundation required |
| G3 | Detect / repair optional: balance vs sum(movement deltas) integrity check job | MEDIUM | Foundation required |
| G4 | Complete org NOT NULL + composite FK contract on InventoryBalance / StockMovement (Release 2 M7) | MEDIUM | Foundation required |
| G5 | Stop accepting `trackingPolicy=lot/serial` in UI/API **or** document as inert until enforced | HIGH (honesty) | Foundation / product honesty |

### Required for current retail / wholesale customers

| ID | Gap | Severity | Roadmap category |
|---|---|---|---|
| G6 | Sales return / void that restocks with link to original sale | HIGH | Required for current customers |
| G7 | Supplier return / reverse receipt for received PO qty | HIGH | Required for current customers |
| G8 | Low-stock / availability based on **available** (onHand−reserved), optionally + open ordered − in-transit | MEDIUM | Required for current customers |
| G9 | Reporting: movement period summary (opening/in/out/closing) from movements | MEDIUM | Required for current customers |
| G10 | Optional opening **value** + movement cost fields (even if method = “explicit cost only”) | HIGH | Required before trustworthy margins; lighter than FIFO |
| G11 | Partial fulfilment (wholesale) — only if customers need it | MEDIUM | PO decision |

### Required before ERP / accounting capabilities

| ID | Gap | Severity | Roadmap category |
|---|---|---|---|
| G12 | Chosen valuation method (moving average and/or FIFO) with COGS on issue | HIGH | Before ERP/accounting |
| G13 | Perpetual GL postings / CoA linkage | HIGH | Before ERP/accounting |
| G14 | Stock reconciliation document + period freeze / backdate rules | MEDIUM | Before ERP/accounting |
| G15 | Purchase invoice matching / SRNB clearing | MEDIUM | Before ERP/accounting |
| G16 | Landed cost vouchers | LOW–MEDIUM | Future enterprise |

### Future enterprise / not currently justified

| ID | Gap | Category |
|---|---|---|
| G17 | Multi-UOM conversion table | Future enterprise — **PO decision** |
| G18 | Bin/rack hierarchy, put-away, pick/pack | Future enterprise / warehouse ops demand |
| G19 | Lot/serial/expiry enforcement | Future — regulated goods demand |
| G20 | Manufacturing, WIP, subcontracting, BOM, repack | **Not currently justified** |
| G21 | Cross-store / inter-company transfer with tax docs | Future — **PO decision** |
| G22 | Auto-reorder engine / material requests | Future |

---

## Part 6 — Recommended implementation roadmap

Dependency order. Reflects CounterStock’s engine, not an ERPNext module clone.

### Preserve (do not rip out)

- `applyStockChange` / reserve / `consumeReservedStock` as the only physical mutation path  
- Warehouse × Sku balance grain and append-only movements  
- Stocked vs non_stocked + commitment/physical gates  
- QuantityMode discrete/measured + unitLabel (not fake multi-UOM)  
- Same-store transfer lifecycle  
- PO ≠ stock; receipt posts stock  
- POS atomic checkout + idempotency  
- Counter confirm/fulfil reservation model  
- Independent Service catalogue; Product import `service`→`non_stocked`  
- Sales commercial snapshots  

### Phase A — Engine reliability (foundation)

1. Partial unique index for one `OPENING_STOCK` per (warehouseId, skuId)  
2. Idempotency keys or equivalent safe retry for stock write APIs  
3. Finish org integrity columns on balance/movement when Release 2 contract lands  
4. Product honesty: lot/serial either inert-and-hidden or explicitly “not enforced”  

### Phase B — Retail/wholesale operational completeness

1. Sales returns (restock decision, original sale link, reason)  
2. Supplier returns / receipt reversal  
3. Availability-aware low stock + simple projected qty = onHand − reserved + ordered − in_transit (define each term explicitly)  
4. Period movement report  
5. Optional explicit cost on opening/receipt/sale COGS snapshot (**without** claiming FIFO/MA yet) — **requires PO method decision**  

### Phase C — Stronger wholesale (if demanded)

1. Partial order fulfilment / delivered qty  
2. Cross-store transfers (if multi-shop logistics require)  
3. Pick lists (only with warehouse complexity demand)  

### Phase D — ERP-grade inventory (future)

1. Valuation method selection + historical reproducibility  
2. GL integration  
3. Reconciliation locks / stock freeze  
4. Multi-UOM, batches/serials, bins — only with clear customer evidence  

### Explicitly exclude from current scope

- Manufacturing / WIP / subcontracting  
- Landed cost vouchers as day-one  
- Merging Services into Product Item Master  
- Replacing quantityMode with ERPNext UOM tables  
- Hierarchical warehouses “for architecture’s sake”  

---

## Part 7 — Product-owner decisions required

Only decisions that need PO input (do **not** reopen approved Product & Service architecture):

1. **Valuation ambition for next 1–2 releases:** (a) quantity-only inventory, (b) explicit cost snapshots without FIFO/MA, or (c) full moving-average/FIFO + COGS.  
2. **Sales returns MVP:** restock always vs restock/damage write-off choices; who may authorize.  
3. **Supplier returns:** required now vs workaround via adjustment + manual PO discipline.  
4. **In-transit reporting:** accept “org total dips until receive” vs introduce transit warehouse balances.  
5. **Multi-UOM:** defer (recommended) vs schedule conversion tables for wholesale packaging.  
6. **Lot/serial:** hide inert fields vs keep visible as “coming soon” vs implement enforcement for a vertical.  
7. **Cross-store transfers:** remain blocked vs roadmap for multi-shop.  
8. **Partial fulfilment:** needed for wholesale counter orders now?  
9. **Adjustment authority:** is `stock.write` enough for `DATA_FIX`, or a stronger role?  

**Already approved — do not reopen:** independent Service catalogue; Product CSV `service`→`non_stocked` preserve; non-merge of Services into Product master.

---

## Part 8 — Audit limitations

1. **Source + tests only** — production behaviour, real concurrency under production load, and live data integrity were **not** verified.  
2. **No production DB** — cannot confirm whether any balance already diverges from movement history in deployed environments.  
3. **Dirty worktree** — Service Phase 1 and Setup Agent changes were not executed or migrated; inventory conclusions assume current inventory modules on HEAD remain authoritative.  
4. **UI exhaustiveness** — primary evidence is server commands/APIs/tests; every screen edge case was not manually exercised in a browser.  
5. **Reference doc vs product scope** — ERPNext-derived sections on manufacturing, LCV, QI, GL were assessed for gap classification only, not as mandatory backlog.  
6. **UNVERIFIED items:** end-to-end export of `non_stocked` vs `service` label; whether any admin script mutates `StockMovement` in ops practice; as-of inventory rebuild correctness (no implementation to test).  

---

## Appendix — Smallest safe corrective follow-ups (documentation only; not implemented)

If authorized after PO review, the **smallest safe** next engineering steps would be:

1. **G1:** Add a partial unique index on `StockMovement (warehouseId, skuId) WHERE movementType = 'OPENING_STOCK'` and handle unique violation as `OPENING_ALREADY_SET`.  
2. **G5:** Until lot/serial engine exists, reject or ignore non-`none` trackingPolicy in write APIs / hide in UI to avoid false confidence.  
3. **G6 skeleton:** Introduce `RETURN_SALE` (or adjustment reason + mandatory `referenceType=sales_order`) restock path with original order line linkage — still without full valuation if PO chooses quantity-first.  

No fixes were applied in this audit.

---

*End of audit report. Awaiting product-owner review before any implementation.*
