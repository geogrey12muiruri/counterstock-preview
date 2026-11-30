# Sales Transaction and Catalogue Boundary Audit

**Document:** `03-sales-transaction-and-catalogue-boundary-audit.md`  
**Series:** Product / Service Catalogue architecture  
**Nature:** Investigation and documentation only — no implementation.  
**Related proposals (not treated as implemented):** `02-product-and-service-domain-architecture.md`, `03-data-model-and-api-proposal.md`, `04-pos-mixed-sale-specification.md`.

---

## 1. Executive summary

CounterStock today binds every sale to a **warehouse** and every sales line to a **SKU**. `SalesOrder.warehouseId` and `SalesOrderLine.skuId` are required in Prisma; unique `(orderId, skuId)` forbids two lines for the same SKU; POS and counter workflows construct only SKU lines; inventory skips non-stocked product types but still requires a warehouse and SKU identity.

An independent Service catalogue with mixed PRODUCT/SERVICE lines cannot land without schema and workflow changes. The highest-impact blockers are:

| # | Finding | Status |
|---|---------|--------|
| 1 | `SalesOrderLine.skuId` is required; no line without a SKU is representable | **Confirmed** |
| 2 | `@@unique([orderId, skuId])` collapses all line identity to SKU; cannot host service lines or duplicate product lines | **Confirmed** |
| 3 | `SalesOrder.warehouseId` is required at DB and for counter create; POS resolves a warehouse even when all lines are non-stocked | **Confirmed** |
| 4 | Receipt/history display names resolve live from `line.sku.product.name` — not snapshotted on the line | **Confirmed** |
| 5 | Import maps `service` → `non_stocked` product type; Setup Agent reuses product import | **Confirmed** |

Existing `non_stocked` products already sell without stock movements; they are **not** services and must remain products under the proposed boundary.

---

## 2. Audit scope and limitations

**In scope:** SalesOrder / SalesOrderLine schema; warehouse usage on sales paths; receipt and history integrity; POS and counter lifecycles; store pricing; import/export aliases; reporting that reads sales lines; product lifecycle and `catalog.*` permissions as they affect a future Service entity.

**Out of scope (explicitly not redesigned here):** returns/voids, salon scheduling, service packages, service–consumable BOM links, GL/COGS/tax engines, migrating existing `non_stocked` rows to services.

**Constraints observed:** no application, schema, migration, DB write, env, dependency, or git mutations for this audit.

**Evidence grades used below:** **Confirmed** | **Inferred** | **Unverified** | **Decision required**.

---

## 3. Repository and Git baseline

| Item | Value |
|------|--------|
| Branch | `main` |
| HEAD | `4cb0261966b2560098bbf8909fd1a6dae22c799b` (`4cb0261` — *Align product create and inventory with activate-before-stock workflow.*) |
| Working tree (audit start/end) | Dirty: local Setup Agent + nav/schema edits and untracked `docs/architecture/` etc. **Preserved; not cleaned.** |
| Code authority | Tracked application/schema under HEAD plus on-disk Prisma/server files inspected; proposal docs are not treated as shipped behaviour |
| Filename note | Existing `03-data-model-and-api-proposal.md` is a **proposal**. This file is a separate **audit** with a distinct name. |

---

## 4. SalesOrder and SalesOrderLine schema findings

### 4.1 Enums

**Confirmed** — `prisma/schema.prisma`:

| Enum | Values | Role |
|------|--------|------|
| `SalesOrderStatus` | `DRAFT`, `CONFIRMED`, `FULFILLED`, `CANCELLED` | Counter lifecycle; POS lands as `FULFILLED` |
| `SalesChannel` | `COUNTER_ORDER`, `POS` | Separates till vs counter |
| `PaymentMethod` | `CASH`, `MOBILE_MONEY`, `CARD` | Optional on order; required for POS settlement |

No `lineKind`, no tax enums, no service-related enums exist.

### 4.2 SalesOrder fields

**Confirmed** — `SalesOrder` ~L670–719:

| Field | Required? | Notes |
|-------|-----------|--------|
| `id` | yes | cuid |
| `organizationId` | optional (nullable) | Expand M5 comment |
| `storeId` | yes | FK Restrict |
| `warehouseId` | **yes** | FK Restrict — **not nullable** |
| `customerId` | optional | SetNull |
| `status` | yes | default `DRAFT` |
| `channel` | yes | default `COUNTER_ORDER` |
| Payment fields | optional | POS fills them |
| `discountAmount` | yes | default `0`, Decimal(18,4) |
| `receiptNumber` | optional | unique with `storeId` when set |
| `idempotencyKey` / `idempotencyPayloadHash` | optional | POS; unique `(storeId, idempotencyKey)` allows multiple NULLs |
| Lifecycle timestamps / actor FKs | optional except `createdById` | |
| `notes` | optional | |

**Indexes of note:** `(storeId, status, createdAt)`, `(storeId, channel, createdAt)`, `(warehouseId, status)`.

### 4.3 SalesOrderLine fields

**Confirmed** — `SalesOrderLine` ~L721–737:

| Field | Required? | Notes |
|-------|-----------|--------|
| `id` | yes | Line row identity |
| `organizationId` | optional | |
| `orderId` | yes | Cascade delete with order |
| `skuId` | **yes** | FK Restrict to `Sku` |
| `quantity` | yes | Decimal(18,4) |
| `unitPrice` | yes | Decimal(18,4) — **transaction snapshot of price** |
| Timestamps | yes | |

**Unique constraint:** `@@unique([orderId, skuId])` (L735).  
**Index:** `[skuId]`.

No fields for: product/service name, SKU code, description, discount-per-line, tax, `lineKind`, `serviceId`.

### 4.4 Answers to mandated schema questions

| Question | Answer | Grade |
|----------|--------|-------|
| Is `warehouseId` mandatory? | **Yes** at database; also required by counter Zod (`createOrderBodySchema`); POS Zod allows omit but runtime always resolves a warehouse | **Confirmed** |
| Is `skuId` mandatory on a line? | **Yes** | **Confirmed** |
| How are lines uniquely identified? | Primary key `id`; business uniqueness `(orderId, skuId)` | **Confirmed** |
| Schema support for line without SKU? | **No** | **Confirmed** |
| Historical snapshots vs live catalogue? | **Price + qty** stored on line; **name/code/unitLabel** resolved from current `Sku` → `Product` at read time | **Confirmed** |
| Qty / price / discount / tax / totals / payment | Qty + unitPrice on line; order-level `discountAmount`; grand total computed in app (`quantity * unitPrice` then subtract discount); payment on order; **no tax fields in schema** | **Confirmed** |
| Constraints blocking safe service lines? | Required `skuId`; unique on `skuId`; required order `warehouseId`; Restrict FK to Sku | **Confirmed** |
| Constraints needing reconsideration for typed lines | Nullable/exclusive refs; replace or narrow `@@unique([orderId, skuId])`; optional `warehouseId`; possibly persisted `lineKind` + check constraint | **Inferred** from above |

### 4.5 Consequence of `(orderId, skuId)` for mixed/service orders

**Confirmed:** Two product lines with the same SKU are rejected in app (`ORDER_DUPLICATE_SKU` in `order-commands.ts` L76–85 and `pos-checkout.ts` L102–112) and by the DB unique. A service line has no SKU today; inventing a synthetic SKU would violate the proposed catalogue boundary. Leaving `skuId` null for services requires dropping/replacing the unique constraint (e.g. unique only where `skuId IS NOT NULL`, or unique on `(orderId, lineKind, skuId)` / `(orderId, serviceId)` with partial indexes).

```mermaid
erDiagram
  SalesOrder ||--|{ SalesOrderLine : lines
  SalesOrder }o--|| Warehouse : warehouseId
  SalesOrderLine }o--|| Sku : skuId
  Sku }o--|| Product : product
```

---

## 5. Warehouse dependency analysis

### 5.1 Required by DB, app, or both?

| Layer | Product-containing order | All-non-stocked product order | Proposed service-only |
|-------|--------------------------|-------------------------------|------------------------|
| DB `SalesOrder.warehouseId` | Required | Required | **Would break** unless nullable |
| Counter Zod `warehouseId` | Required | Required | Breaks without schema+validation change |
| POS Zod `warehouseId` | Optional input | Optional | Still resolves warehouse in code |
| Inventory | Only stocked lines | Skipped (`productType !== "stocked"`) | N/A if no product lines |

**Confirmed:** warehouse is mandatory in **both** DB and counter validation; POS always binds a warehouse at create (`pos-checkout.ts` ~L465, L519).

### 5.2 Dependency table

| Workflow | File | Symbol / area | Lines (approx) | Uses warehouse how | Needs warehouse genuinely? |
|----------|------|---------------|----------------|--------------------|----------------------------|
| Counter create | `lib/validations/order.ts` | `createOrderBodySchema` | 28–29 | Required string | For stocked fulfilment later; inherited for all counter orders |
| Counter create | `server/orders/order-commands.ts` | `createOrder` | 194–232 | Loads warehouse; writes `warehouseId` | Same |
| Counter confirm/fulfil | `server/orders/order-commands.ts` | reserve/consume paths | (stocked branch) | Uses order.warehouseId | **Yes** for stocked lines |
| POS checkout | `lib/validations/pos.ts` | `posCheckoutBodySchema` | 22 | Optional | Soft at API |
| POS checkout | `server/pos/pos-checkout.ts` | `resolveWarehouse`, `salesOrder.create` | 210+, 465, 519, 549–573 | Always sets warehouse; inventory only if stocked | **Yes** if any stocked product; **inherited** if only non_stocked |
| POS receipt read | `server/pos/pos-queries.ts` | `getPosSaleByReceipt` | ~132+ | Order includes warehouse relation (display/context) | Display only |
| Order detail | `server/orders/order-queries.ts` | detail mapper | 208–209 | Exposes `warehouseId` / `warehouseName` | Display; assumes non-null |
| Overview / sales pulse | `server/overview/overview-dashboard-query.ts` | sales aggregation | ~473+, 577+ | Lines via sku; inventory filters use warehouse separately | Sales revenue does not require warehouse for math; inventory widgets do |
| Inventory movements | `server/pos/pos-checkout.ts` / reserve-stock | `SALE` movements | 549–573 | `warehouseId` on movement | **Yes** for stocked |
| Auth | tenancy `canInStore` | orders/pos permissions | — | Store-scoped, not warehouse-scoped for sale create | Warehouse not the auth boundary for sales write |

### 5.3 What breaks if service-only orders have nullable warehouse?

**Confirmed / Inferred:**

1. Prisma model + migration required; all TypeScript assuming `warehouseId: string` and `order.warehouse.name` without null checks break (order detail L208–209).
2. Index `(warehouseId, status)` remains valid with nulls in Postgres.
3. Counter create Zod and UI warehouse pickers must allow omit for service-only (and reject omit when product lines present) — **not present today**.
4. POS `resolveWarehouse` must short-circuit when no product lines need warehouse context.
5. Any report filtering “sales by warehouse” would under-count service-only tickets unless they use store instead — **Inferred** from overview patterns; exact warehouse-only sales filters **Unverified** beyond overview inventory filters.

### 5.4 Mixed orders

**Decision required / Inferred:** Mixed carts can keep requiring a warehouse whenever any **product** line is present (aligned with `04-pos-mixed-sale-specification.md`). Stocked lines need it for inventory; non_stocked product lines today still store a warehouse without using it for movements — that assumption can continue for mixed product+service tickets.

### 5.5 Assumption: order always has a warehouse even with no inventory

**Confirmed:** POS loop skips inventory for `productType !== "stocked"` but still writes `warehouseId` (L549–551 continue; create always sets warehouse). Non-stocked-only POS sales already demonstrate “warehouse without inventory ops.”

---

## 6. Historical receipt and snapshot analysis

### 6.1 What is persisted vs resolved live

| Data | Stored on sale? | Source at reprint/history |
|------|-----------------|---------------------------|
| Quantity | `SalesOrderLine.quantity` | Line |
| Unit price charged | `SalesOrderLine.unitPrice` | Line (**snapshot**) |
| Line total | Not stored | `qty * unitPrice` in queries |
| Order discount | `SalesOrder.discountAmount` | Order |
| Grand total | Not stored as column | Computed |
| Payment / tender / change / method / reference | Order fields | Order |
| Receipt number | `SalesOrder.receiptNumber` | Order |
| Product name | **Not on line** | `line.sku.product.name` |
| SKU code | **Not on line** | `line.sku.code` |
| Unit label | **Not on line** | `line.sku.product.unitLabel` (POS) |

**Evidence:**

- Write: `pos-checkout.ts` L537–543 — only `skuId`, `quantity`, `unitPrice`.
- Read: `pos-checkout.ts` `okFromStoredSale` L377–381; `pos-queries.ts` ~L184; `order-queries.ts` L185–196 — all use live catalogue names.

### 6.2 Rename / SKU change / deactivate impact

| Event | Receipt money accuracy | Receipt label accuracy |
|-------|------------------------|------------------------|
| Product renamed | Money OK | **Name changes on reprint** |
| SKU code changed | Money OK | **Code changes** |
| Store sell price changed after sale | Money OK (line `unitPrice`) | N/A |
| Product deactivated / archived | Money OK if SKU row remains | Name still readable if product row exists; Restrict FK blocks SKU delete while lines reference it |
| Proposed service renamed | N/A today | Same live-join risk unless snapshot fields added |

**Confirmed:** historical **monetary** integrity for unit price is preserved; **descriptive** integrity is **not** snapshotted. Spec proposals that require faithful reproduction after rename need new snapshot columns (name, code, optional unit) for both product and service lines.

### 6.3 Minimum snapshot set for faithful receipt (recommendation for design — not implemented)

For each line: `lineKind`, catalogue ref id, **displayName**, optional **code**, `quantity`, `unitPrice`, optional `unitLabel`.  
For order: `receiptNumber`, payment fields, `discountAmount`, store identity, timestamps.  
Warehouse name optional for service-only.

**Decision required:** whether MVP tolerates live name joins (current behaviour) or requires snapshots before shipping services.

---

## 7. POS and counter-order workflow analysis

### 7.1 Lifecycle comparison

```mermaid
flowchart LR
  subgraph POS
    P1[Validate SKU lines] --> P2[Resolve warehouse + StoreSkuSellPrice]
    P2 --> P3[assertCommitmentAllowed]
    P3 --> P4[Create FULFILLED order + lines]
    P4 --> P5[Stocked only: reserve + SALE consume]
    P5 --> P6[Receipt + idempotency]
  end
  subgraph Counter
    C1[Create DRAFT + warehouse + SKU lines] --> C2[Update draft]
    C2 --> C3[CONFIRM: reserve stocked]
    C3 --> C4[FULFIL: consume SALE]
    C3 --> C5[CANCEL: release]
  end
```

### 7.2 POS (`server/pos/pos-checkout.ts`, `lib/validations/pos.ts`)

| Step | Behaviour | SKU assumption |
|------|-----------|----------------|
| Input | `lines: { skuId, quantity }[]`; prices **not** client-authored | Required skuId |
| Normalize | Duplicate SKU → `ORDER_DUPLICATE_SKU` | SKU key |
| Price | `StoreSkuSellPrice` by `(storeId, skuId)` | Required |
| Commitment | `assertCommitmentAllowed` / `loadSkuProductState` | Product via SKU |
| Tx | Single `$transaction`; idempotency key + payload hash | Whole cart |
| Inventory | Only `stocked` | Still SKU-keyed |
| Consumers | POS sales list/by-receipt; overview today sales | Expect sku on lines |

### 7.3 Counter (`server/orders/order-commands.ts`, `lib/validations/order.ts`)

| Step | Behaviour | SKU assumption |
|------|-----------|----------------|
| Create | Client supplies `unitPrice` per line (unlike POS) | Required skuId + warehouseId |
| Update draft | Replace lines; warehouse fixed at create | SKU lines |
| Confirm / fulfil / cancel | Channel must not be POS; stocked lines touch inventory | Iterates lines by skuId |
| Queries | List/detail join sku.product | Required |

### 7.4 Typed lines compatibility

**Inferred:** A shared `SalesOrderLine` with `lineKind` can serve both channels **if** every lifecycle path that today maps `line.skuId` is updated to:

- branch inventory only for `PRODUCT` + stocked;
- skip SKU uniqueness for service ids;
- allow counter drafts that are service-only (warehouse policy TBD);
- keep POS idempotency hashing over the full typed payload.

**Risk:** Counter today accepts client `unitPrice`; POS does not. Service pricing authority must be defined per channel (**Decision required**) to avoid inconsistent representations.

**Returns/voids:** Not implemented as a first-class flow in this audit pass; any future return-by-SKU assumption would need the same typing — recorded as **Unverified** beyond absence of dedicated return models in the SalesOrder area inspected.

---

## 8. Pricing and store configuration findings

### 8.1 Current product pricing architecture

**Confirmed** — `prisma/schema.prisma` L825–868:

| Model | Role |
|-------|------|
| `StoreSkuSellPrice` | Current sell price per `(storeId, skuId)`; `unitPrice > 0` CHECK (M4); composite org FKs; **not** price history — transaction price lives on `SalesOrderLine.unitPrice` |
| `ProductStoreConfiguration` | Store enablement: `enabled`, `salesEnabled`, `purchasingEnabled`, reorder hints; unique `(productId, storeId)` |

**Checkout resolution (POS):** load `StoreSkuSellPrice` for each line; missing price fails checkout (`pos-checkout.ts` ~L299–311).  
**Availability:** commitment / PSC / product status gates (catalogue commitment module).  
**Price changes:** affect future checkouts only; past lines keep `unitPrice`.

### 8.2 What an independent service needs

Minimum to sell at POS with server authority:

1. Org-owned Service record (active/inactive).
2. A price source at checkout time.
3. Optional store enablement if multi-store orgs sell different subsets.

### 8.3 Pricing strategy trade-offs

| Approach | Pros | Cons | Fit to current tenancy |
|----------|------|------|------------------------|
| 1. Org-level service price only | Simplest; one row per service | No per-store price variance | Weak if stores already diverge on SKU prices |
| 2. Store-specific only (`StoreServiceSellPrice`) | Mirrors `StoreSkuSellPrice`; POS pattern reuse | More rows; every store must be priced before sell | **Strong pattern match** |
| 3. Org default + optional store override | Flexible | More resolution logic / fallback rules | Good long-term; heavier MVP |

**Minimum viable consistent with tenancy:** **Decision required.** Evidence leans toward store-level sell price (option 2 or 3) because POS already refuses sale without a store SKU price, and Free tier is store-scoped. Org-only pricing is viable only if product owners accept divergent product vs service pricing models.

Do **not** assume a 1:1 mirror is mandatory; services have no SKU/barcode/warehouse dimension, so PSC-equivalent may be a thinner `StoreServiceConfiguration(enabled)` or fold enablement into price row presence.

---

## 9. Import / export and Setup Agent compatibility

### 9.1 Where `service` → `non_stocked` lives

**Confirmed** — `lib/catalogue/import-mapping.ts` `BUILTIN_VALUE_ALIASES.type` L147–157:

```text
service → non_stocked
digital → non_stocked
```

Used by the product CSV import mapping pipeline. Setup Agent catalogue import wraps `importProductsFromCsv` (`server/setup-agent/action-executor.ts`) — **no separate service type** in Setup Agent.

### 9.2 Duplication

Aliases are centralized in `import-mapping.ts` value maps (**Confirmed**). Export behaviour that emits `non_stocked` rather than `service` — **Unverified** in this pass (not fully traced). No second hard-coded `service→non_stocked` map found under `lib/catalogue` beyond this alias table.

### 9.3 Conflict with future Service catalogue

| Risk | Detail |
|------|--------|
| Import continues mapping `service` → product `non_stocked` | New Service CSV or column would collide semantically with legacy alias |
| Existing rows | Products created via alias remain `ProductType.non_stocked` — must **not** auto-migrate to Service |
| Digital vs service | Both aliases collapse to the same product type today — **no residual discriminator** |

### 9.4 Safe compatibility strategy (recommend; do not implement)

1. **Leave** `service` / `digital` → `non_stocked` aliases unchanged for product import (backward compatible).
2. Introduce a **separate** service import path/format (or explicit column `catalogue_kind=service`) that never writes `Product`.
3. Document that CSV value `service` in **product** import still means non-stocked **product**.
4. Optional later: deprecate alias with warning — **Decision required**.
5. Setup Agent: new stage/actions only after Service domain APIs exist; until then Setup Agent must not invent services via product import.

---

## 10. Reporting and analytics impact

### 10.1 Consumers inspected

| Consumer | File | Aggregation | SKU / name / warehouse |
|----------|------|-------------|-------------------------|
| Overview sales pulse | `server/overview/overview-dashboard-query.ts` | Today revenue by order totals; top products by `line.skuId` | Live `line.sku.product.name`; assumes skuId |
| Order list/detail | `server/orders/order-queries.ts` | Line money from qty×price | Live names; warehouse required in DTO |
| POS sales list / by receipt | `server/pos/pos-queries.ts` | Receipt replay | Live names; skuId on lines |
| SKU open-work / archive blockers | `server/orders/order-queries.ts` `countOpenSalesOrdersForSkus`, `skuIdsReferencedBySalesOrders` | Counts by skuId | Product lifecycle only |

### 10.2 Impact of typed lines

| Report need | If untyped service lines forced through fake SKUs | If typed lines with nullable skuId |
|-------------|---------------------------------------------------|-------------------------------------|
| Revenue by order | OK | OK if order totals include all lines |
| Top-selling products | Pollutes product ranks with services | Must filter `lineKind=PRODUCT` |
| Service revenue | Invisible as service | Needs `lineKind=SERVICE` (or serviceId) grouping |
| Qty reports | Meaningless for time-based services if treated as stock qty | Separate metrics |
| Double count | Risk if service also mirrored as product | Avoid dual catalogue write |

**Minimum changes to avoid omit / mis-attribute / double-count:**

1. Persist line kind (or reliable exclusive FKs).
2. Order-level revenue sums **all** lines (already qty×price — works if service lines exist).
3. Product leaderboards **exclude** service lines.
4. Optional service leaderboard — **Decision required** for MVP.
5. Do not create shadow products for services.

Tax/COGS/GL: none in schema — out of scope.

---

## 11. Catalogue lifecycle and tenancy findings

### 11.1 Product lifecycle (relevant pattern)

**Confirmed** — `server/catalogue/lifecycle.ts`: statuses `draft` → `active` / `archived`; `deactivate` → `inactive`; archive gated by open work (`product-open-work.ts`), including open sales orders referencing SKUs.

**Referential integrity:** `SalesOrderLine.sku` is `onDelete: Restrict` — historical lines block SKU deletion. Soft lifecycle (inactive/archived) preferred over hard delete.

**Permissions:** `catalog.read` / `catalog.write` in `lib/rbac/permissions.ts` L16–17, L46–47. No `services.*` permissions.

### 11.2 Implications for Service

| Topic | Finding |
|-------|---------|
| Org ownership | Products are org-scoped; services should follow same tenancy **Inferred** |
| Store availability | PSC pattern or price-row-as-enablement **Decision required** |
| Historical refs | Prefer Restrict FK from sales line → Service; block hard delete |
| Mirror product lifecycle? | Reasonable for active/inactive/archive; services skip stock blockers | **Decision required** |
| Permissions | Extend `catalog.*` vs add `services.read/write` | **Decision required** — separate perms clearer for least privilege; extending `catalog.write` is smaller MVP surface |

---

## 12. Proposed typed transaction model assessment

Proposed model (PRODUCT line → SKU; SERVICE line → Service; mixed one order; warehouse if product lines need context; one payment/receipt/idempotency) vs current code:

### 12.1 Evaluation matrix

| Concern | Assessment | Grade |
|---------|------------|-------|
| 1. Persist `lineKind` vs derive | **Derive-only is unsafe** if both FKs nullable without a discriminant (ambiguous null/null). Prefer persisted `lineKind` **or** DB CHECK enforcing exactly one of `(skuId, serviceId)`. Derivation from “skuId present” works only if CHECK holds | **Inferred** |
| 2. Exactly one valid reference | Need CHECK / app invariant: PRODUCT ⇒ skuId set, serviceId null; SERVICE ⇒ opposite | Not in schema today |
| 3. Historical product lines | Existing rows are implicitly PRODUCT with skuId; migration backfill `lineKind=PRODUCT` if column added | **Inferred** |
| 4. Unique constraint | Replace `@@unique([orderId, skuId])` with partial uniques: `(orderId, skuId)` WHERE skuId NOT NULL; `(orderId, serviceId)` WHERE serviceId NOT NULL | **Confirmed need** |
| 5. Service-only orders | Requires nullable `SalesOrder.warehouseId` + validation rules + null-safe reads | **Confirmed** |
| 6. Counter workflows | Every normalize/confirm/fulfil path assumes skuId; counter client prices vs POS server prices | **Confirmed** gap |
| 7. Inventory eligibility | POS already skips non-stocked; extend to “PRODUCT && stocked” only; never pass service lines to reserve/consume | Pattern exists |
| 8. Atomic checkout + idempotency | Keep single transaction; extend payload hash to typed lines; one key covers mixed cart | Pattern exists |
| 9. Receipt/report queries | Must stop assuming `line.sku` always present; union join or conditional includes; snapshot decision | **Confirmed** |

### 12.2 Approach comparison (no single pick without owner input)

| Approach | Description | Trade-off |
|----------|-------------|-----------|
| A. Widen `SalesOrderLine` | Add `lineKind`, nullable `skuId`, `serviceId` | One table; migration careful; matches proposal docs |
| B. Separate line tables | `SalesOrderProductLine` / `SalesOrderServiceLine` | Cleaner constraints; heavier queries/receipts |
| C. Synthetic SKUs for services | No schema break | **Rejects** stated boundary; pollutes inventory/catalogue; conflicts with import alias history |

**Evidence supports A or B; C contradicts the business boundary.**

---

## 13. Confirmed gaps and implementation risks

| ID | Gap / risk | Severity |
|----|------------|----------|
| G1 | Required `skuId` + unique `(orderId, skuId)` | Blocker |
| G2 | Required `warehouseId` on all orders | Blocker for service-only |
| G3 | POS/counter validations and commands are SKU-only | Blocker |
| G4 | Live name joins — weak descriptive audit trail | High if faithful receipts required |
| G5 | Import alias `service`→`non_stocked` semantic collision | High for ops confusion |
| G6 | Reports assume skuId (top products) | Medium — wrong analytics if ignored |
| G7 | No Service model / store price / permissions | Blocker (catalogue side; see companion audits) |
| G8 | Counter client-priced lines vs POS server prices for services | Medium consistency risk |
| G9 | Order detail UI/API non-null warehouse name | Medium when nullable |
| G10 | Setup Agent only imports products | Medium — will silently keep creating non_stocked products if users say “service” |

---

## 14. Decisions requiring product-owner approval

1. **Approve independent Service catalogue** vs continue encoding services as `non_stocked` products.
2. **Warehouse nullability:** allow null only for service-only orders; require warehouse when any product line present?
3. **Line persistence model:** Approach A (typed columns on `SalesOrderLine`) vs B (split tables).
4. **Persist `lineKind`** vs CHECK-only exclusive FKs.
5. **Service pricing:** org-only vs store-specific vs default+override.
6. **Receipt snapshots:** require name/code snapshot before services ship?
7. **Counter channel:** may counter orders include services in MVP, or POS-only first?
8. **Permissions:** extend `catalog.*` or add `services.*`.
9. **Import:** keep `service`→`non_stocked` alias forever vs deprecate with warnings; how to import true services.
10. **Reporting MVP:** service revenue breakout required at launch?
11. **Existing non_stocked:** confirm **no** automatic conversion to Service (recommended: never automatic).

---

## 15. Recommended implementation sequence

Documentation / approval gate only — not a build commit plan:

1. **Lock decisions** in §14 (especially warehouse, line shape, pricing, counter scope).
2. **Schema design** (companion to `03-data-model-and-api-proposal.md`): nullable warehouse rules; typed line constraints; backfill `PRODUCT` for existing lines; partial uniques.
3. **Service catalogue + store price/enablement** (no sales yet).
4. **POS mixed checkout** (idempotency + inventory filter + receipt DTO null-safe) — highest user value.
5. **Reporting filters** (exclude services from product tops; optional service totals).
6. **Counter mixed/service** if approved — after POS stabilizes (counter has draft lifecycle complexity).
7. **Import/Setup Agent** service paths — last, with alias compatibility intact.
8. **Snapshot columns** if decision #6 requires them (can ship with step 4).

Do not migrate existing `non_stocked` products in this sequence.

---

## 16. Evidence appendix

### 16.1 Schema

| Path | Symbol | Lines | Observation |
|------|--------|-------|-------------|
| `prisma/schema.prisma` | `SalesOrderStatus`, `SalesChannel`, `PaymentMethod` | 559–576 | No line kind |
| `prisma/schema.prisma` | `SalesOrder` | 670–719 | `warehouseId String` required |
| `prisma/schema.prisma` | `SalesOrderLine` | 721–737 | `skuId` required; `@@unique([orderId, skuId])` |
| `prisma/schema.prisma` | `StoreSkuSellPrice` | 825–845 | Store×SKU price; tx price on line |
| `prisma/schema.prisma` | `ProductStoreConfiguration` | 847–868 | Store enablement |

### 16.2 POS / orders

| Path | Symbol | Lines | Observation |
|------|--------|-------|-------------|
| `lib/validations/pos.ts` | `posLineSchema`, `posCheckoutBodySchema` | 14–51 | skuId required; warehouse optional |
| `lib/validations/order.ts` | `createOrderBodySchema`, `orderLineSchema` | 22–41 | warehouse + skuId + client unitPrice |
| `server/pos/pos-checkout.ts` | `normalizeLines`, create, inventory loop | 102–120, 515–574 | SKU cart; warehouse always set; stocked-only movements |
| `server/pos/pos-queries.ts` | `getPosSaleByReceipt` | ~132–188 | Live product name |
| `server/orders/order-commands.ts` | `normalizeLines`, `createOrder` | 76–97, 187–248 | Duplicate SKU guard; warehouse required |
| `server/orders/order-queries.ts` | detail lines; `skuIdsReferencedBySalesOrders` | 185–209, 263–273 | Live names; Restrict usage for lifecycle |

### 16.3 Pricing / import / reports / RBAC

| Path | Symbol | Observation |
|------|--------|-------------|
| `lib/catalogue/import-mapping.ts` | `BUILTIN_VALUE_ALIASES.type` L156–157 | `service`/`digital` → `non_stocked` |
| `server/setup-agent/action-executor.ts` | imports `importProductsFromCsv` | Product-only catalogue setup |
| `server/overview/overview-dashboard-query.ts` | top products map ~566–601 | Keyed by `line.skuId`, live names |
| `lib/rbac/permissions.ts` | `catalog.read` / `catalog.write` | No service permissions |
| `server/catalogue/lifecycle.ts` | status transitions | Pattern for future Service |
| `server/catalogue/commitment-eligibility.ts` | non-stocked skip stock | Inventory already type-aware for products |

### 16.4 Proposal docs (non-implementation evidence)

| Path | Role |
|------|------|
| `docs/architecture/product-service-catalogue/04-pos-mixed-sale-specification.md` | Target mixed-sale behaviour — **not** current code |
| `docs/architecture/product-service-catalogue/03-data-model-and-api-proposal.md` | Proposed schema — distinct from this audit |

### 16.5 Conflict: documentation vs implementation

`04-pos-mixed-sale-specification.md` describes service-only sales with null warehouse and `lineKind` on lines. **Implementation** requires non-null `warehouseId` and `skuId` with unique `(orderId, skuId)`. Treat the specification as aspirational; this audit records the gap.

---

*End of audit. No application code, Prisma schema, migrations, database state, environment, or deployment configuration were modified to produce this document.*
