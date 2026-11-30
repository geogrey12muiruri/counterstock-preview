# Data Model and API Proposal

**Status:** Historical proposal. **Superseded for MVP scope and product decisions** by `04-consolidated-…` and `09-…`. Not implemented.  
**Current schema baseline:** `prisma/schema.prisma` @ audit commit. Implementation is **not** authorized by product decisions alone.

---

## 1. Current schema assessment (VERIFIED)

Sellable path today:

```text
Product (type stocked|non_stocked) ─1:1─▶ Sku
                                      ├─ StoreSkuSellPrice
                                      ├─ InventoryBalance / StockMovement (stocked)
                                      └─ SalesOrderLine.skuId (required)
SalesOrder.warehouseId (required)
```

Strengths for mixed non-goods:

- Inventory already skipped for `non_stocked`.
- Shared POS order + payment + idempotency.

Weaknesses vs independent services:

- Forced Product + Sku.
- Forced warehouse on every sale.
- No line-level type; reporting must join Product.
- Unique `(orderId, skuId)` cannot represent SKU-less lines.
- Product permissions/UI own “services”.

---

## 2. Alternatives considered

### Option A — Continue with `ProductType.non_stocked` only

| Criterion | Assessment |
|-----------|------------|
| Domain clarity | Poor for beauty services (still “products”) |
| Referential integrity | Strong for SKU world; wrong shape for services |
| POS compatibility | High — already works |
| Inventory isolation | Good for stock mutations |
| Reporting | Weak without type joins + UX |
| Migration | Minimal |
| Client constraints | **Fails** (requires Product, SKU, warehouse) |

**Rejected** as the long-term service catalogue. May remain for non-inventory *product* charges.

### Option B — Shared CatalogueItem abstraction (STI / polymorphic parent)

Single `CatalogueItem` with `kind: PRODUCT | SERVICE` and optional inventory child.

| Criterion | Assessment |
|-----------|------------|
| Domain clarity | Medium — risks leaking inventory fields onto services |
| Query complexity | Higher |
| Migration | Large (Product reshape) |
| Fit to current app | Poor — Product/Sku split is deep across inventory, PO, transfers |

**Rejected** for this codebase: would rewrite the mature product/SKU spine for limited gain.

### Option C — Separate `Service` model + shared `SalesOrder` with typed lines (RECOMMENDED)

| Criterion | Assessment |
|-----------|------------|
| Domain clarity | Strong |
| Referential integrity | Service lines FK to Service; product lines FK to Sku |
| Type safety | Enum/discriminated line kind + DB CHECK |
| POS compatibility | Extend cart/checkout; keep payment/idempotency |
| Inventory isolation | Service IDs never accepted by inventory APIs |
| Reporting | Filter by line kind |
| Multi-tenancy | Mirror Product org ownership |
| Migration | Additive; historical SKU lines unchanged |
| Extensibility | Duration/staff later without touching Product |

**Recommended** as best fit to existing CounterStock and client constraints.

### Option D — Separate Service + separate ServiceSale header

Two sale documents for one customer visit.

**Rejected:** breaks shared checkout/receipt/payment already implemented; worse UX and reporting.

---

## 3. Recommended domain model (PROPOSED)

### 3.1 New catalogue entities

```text
Organization
  ├── ServiceCategory? (optional tree; separate from Product Category)
  └── Service
        id, organizationId
        code (unique per org)          — service identifier, not a Sku
        name, description?
        categoryId?
        status (active|inactive at minimum)
        durationMinutes? (optional; gated)
        createdAt, updatedAt

StoreServiceConfiguration (optional but recommended)
  organizationId, storeId, serviceId
  enabled, salesEnabled

StoreServiceSellPrice
  organizationId, storeId, serviceId
  unitPrice
```

Notes:

- **No** `skuId`, warehouse, barcode, quantityOnHand, trackingPolicy, isStockable.
- Default `isPurchasable` concept does not apply — services are not PO lines.
- Prefer **not** reusing `Category` for products unless product owners explicitly want one tree; separate `ServiceCategory` avoids inventory-adjacent category UX and reporting conflation.

### 3.2 Sales line shape (PROPOSED)

Extend `SalesOrderLine` to a discriminated sellable reference:

| Field | Product line | Service line |
|-------|--------------|--------------|
| `lineKind` | `PRODUCT` | `SERVICE` |
| `skuId` | required | null |
| `serviceId` | null | required |
| `quantity` | required | required (typically discrete occurrences) |
| `unitPrice` | snapshot | snapshot |
| `nameSnapshot?` | optional harden | optional harden |

**Constraints (DB + app):**

- Exactly one of `skuId` / `serviceId` set, matching `lineKind`.
- Unique product lines: keep uniqueness on `(orderId, skuId)` where skuId not null.
- Unique service lines: `(orderId, serviceId)` where serviceId not null.
- Inventory code paths load product type **only** when `lineKind = PRODUCT` and sku present.

### 3.3 SalesOrder warehouse (PROPOSED)

Today `warehouseId` is required. Target:

- `warehouseId` **nullable**.
- Validation: if any PRODUCT stocked line exists (or any PRODUCT line that needs fulfilment stock), warehouse **required** and must belong to store.
- Service-only orders: warehouse **null** allowed.
- Mixed orders: warehouse required for product fulfilment; service lines ignore it.

### 3.4 What stays unchanged

- `Product` / `Sku` / barcodes / PSC / StoreSkuSellPrice for physical goods.
- `ProductType.non_stocked` behaviour for existing non-stock products (until a separate deprecation decision).
- Payment columns, receipt numbers, POS idempotency keys on `SalesOrder`.
- Inventory models — no service FKs added.

---

## 4. API contract changes (PROPOSED)

### 4.1 Service catalogue APIs

| Method | Path (illustrative) | Auth |
|--------|---------------------|------|
| GET/POST | `/api/services` | `services.read` / `services.write` (or documented alias under catalog with explicit service scope) |
| PATCH | `/api/services/[id]` | write |
| POST | `/api/services/[id]/lifecycle` | write |
| GET/PATCH | store config / price endpoints | read/write + pricing parity |

Validation: org isolation via store context (same pattern as `resolveCatalogueContext`). Reject cross-org IDs.

### 4.2 POS discovery

Extend or add:

- `GET /api/pos/products` — remain product/SKU search (stocked + optional non_stocked products).
- `GET /api/pos/services` **or** unified `GET /api/pos/sellables?types=product,service`.

Unified sellables response should carry `kind`, stable id (`skuId` or `serviceId`), price, and stock fields only for products.

### 4.3 Checkout payload

Current (VERIFIED):

```json
{ "lines": [{ "skuId": "...", "quantity": 1 }], "idempotencyKey": "...", ... }
```

Proposed:

```json
{
  "lines": [
    { "kind": "PRODUCT", "skuId": "...", "quantity": 2 },
    { "kind": "SERVICE", "serviceId": "...", "quantity": 1 }
  ],
  "warehouseId": "...",
  "idempotencyKey": "..."
}
```

Rules:

- Client **must not** send unit prices (keep server authority).
- PRODUCT lines: existing commitment + stock rules.
- SERVICE lines: org/store enabled, active, priced; **no** stock calls.
- Idempotency hash must include kind + ids + quantities + payment fields (extend `pos-idempotency.ts` canonicalization).
- Backward compatibility: accept legacy `{ skuId, quantity }` as `kind: PRODUCT` during a versioned transition window (see migration plan).

### 4.4 Errors (PROPOSED)

| Code | When |
|------|------|
| `PRICE_REQUIRED` | Missing store price (product or service) |
| `SERVICE_NOT_FOUND` / `SERVICE_NOT_SELLABLE` | Bad/inactive/disabled service |
| `WAREHOUSE_REQUIRED` | Product stocked lines without warehouse |
| `CROSS_TENANT_REFERENCE` | Service/sku outside org/store |
| Existing stock errors | Product lines only |

---

## 5. Validation requirements

Server-side only for money and eligibility:

1. Resolve prices from store price tables — never trust client.
2. Validate quantity mode for products; services default discrete integers unless measured services are explicitly approved later.
3. Mixed carts validated line-by-line; one failing product stock check must not invent service inventory checks.
4. Forbid inventory APIs from accepting `serviceId`.

---

## 6. Reporting model implications

Persist `lineKind` (or infer from non-null FKs) so overview/top-sellers/history can filter:

- Product sales (optionally stocked vs non_stocked product subtype).
- Service sales.
- Combined ticket totals (unchanged payment header).

No GL design in this proposal.

---

## 7. Recommendation summary

Adopt **Option C**: independent `Service` (+ store price/config) and discriminated `SalesOrderLine`, nullable `SalesOrder.warehouseId` with conditional requirement. Retain existing Product/Sku inventory spine. Keep `non_stocked` for true non-stock *products* until an explicit deprecation/migration decision.
