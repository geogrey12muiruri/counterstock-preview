# Current Implementation Audit

**Status:** Documentation only — describes **existing** behaviour (not the approved target architecture).  
**Inspected:** branch `main` @ `4cb0261966b2560098bbf8909fd1a6dae22c799b`  
**Target architecture / product decisions:** see `04-consolidated-…` and `09-…` (proposed; not shipped; implementation not authorized by decisions alone).  
**Classification legend:** **VERIFIED** (source evidence) · **INFERRED** · **PROPOSED** (elsewhere)

---

## 1. Application architecture (relevant boundaries)

CounterStock is a Next.js app with Prisma/Postgres. Relevant module boundaries:

| Domain | Primary locations |
|--------|-------------------|
| Catalogue | `server/catalogue/*`, `app/api/catalogue/*`, `components/catalogue/*` |
| Pricing | `server/pricing/*`, `app/api/pricing/*` |
| Inventory | `server/inventory/*`, `app/api/inventory/*` |
| Counter orders | `server/orders/*` |
| POS till | `server/pos/*`, `app/api/pos/*`, `components/pos/*`, `app/workspace/till` |
| Overview | `server/overview/overview-dashboard-query.ts` |
| Tenancy/RBAC | `server/tenancy/*`, `lib/tenancy/*`, `lib/rbac/permissions.ts` |

Tenant boundary (schema header + models): **Organization** owns catalogue; **Store** scopes operational sales/stock. Product identity is org-scoped; assortment/pricing is store-scoped via `ProductStoreConfiguration` and `StoreSkuSellPrice`.

---

## 2. Product catalogue architecture

### 2.1 Data model (VERIFIED)

Source: `prisma/schema.prisma`.

| Model | Lines | Responsibility |
|-------|-------|----------------|
| `Category` | ~407–427 | Org category tree (`parentId`) |
| `Product` | 430–462 | Org catalogue master: name, description, brand (string), unitLabel, quantityMode, **type**, status, category, tracking, sellable/purchasable |
| `Sku` | 465–489 | 1:1 operational identity; all stock/orders/prices hang off `skuId` |
| `ProductBarcode` | 493–511 | Alternate identifiers → SKU |
| `ProductStoreConfiguration` | 849–868 | Per-store enablement + sales/purchasing flags |
| `StoreSkuSellPrice` | 829–845 | Current store sell price per SKU |
| `CatalogueImportMappingProfile` | 870–883 | Import column mapping |

**Enums:** `ProductType = stocked | non_stocked` (51–54); `ProductStatus = draft | active | inactive | discontinued | archived` (43–49).

**No** Brand model — `Product.brand` is optional `String?`.  
**No** product cost / average-cost column on Product or Sku.

### 2.2 Product lifecycle (VERIFIED)

| Concern | Implementation |
|---------|----------------|
| Create / list / update | `server/catalogue/product-service.ts`; `GET/POST /api/catalogue/products`; `PATCH …/products/[id]` |
| Lifecycle | `product-lifecycle-service.ts` + `lifecycle.ts`; `POST …/lifecycle` (activate, deactivate, discontinue, archive, restore) |
| SKU code change | `changeSkuCode` with usage lock (`sku-usage.ts`, `sku-lock.ts`) |
| Store config | `store-config-service.ts` |
| Barcodes | `barcode-service.ts` + barcode API routes |
| Categories | `category-service.ts` / `category-tree.ts` |
| Import / export | `product-import-service.ts`; CSV type aliases map `service`/`digital` → `non_stocked` (`lib/catalogue/import-mapping.ts` 147–158) |
| Commitment gate | `commitment-eligibility.ts` — sale/purchase/transfer/stock_in eligibility |
| UI | `ProductFormPanel`, `ProductTable`/`ProductListTable`, `ProductHubView`, import UI under `components/catalogue/` |

Default create type is `stocked` (`lib/validations/catalogue.ts`). Create always allocates a **Sku** row with the product (VERIFIED in product-service create path).

### 2.3 Product vs inventory responsibilities (VERIFIED)

| Catalogue owns | Inventory owns |
|----------------|----------------|
| Identity, type, status, sellable/purchasable, category, brand, PSC, barcodes | `InventoryBalance`, `StockMovement`, warehouses, transfers, reservations |
| Commitment gate for *new* sale/purchase/transfer/stock_in | Physical gate `assertPhysicalMutationAllowed` (`inventory-commands.ts` 76–88) — blocks non-stocked |
| Reorder hints on PSC (planning) | Authoritative qty on warehouse × sku |

Inventory list filters `type: "stocked"` (`inventory-balance-queries.ts`).

### 2.4 Attributes vs client candidate list

| Candidate attribute | Current support |
|---------------------|-----------------|
| Name, description | VERIFIED — Product fields |
| SKU / product code | VERIFIED — Sku.code (required row) |
| Barcode | VERIFIED — ProductBarcode |
| Category | VERIFIED — Category + optional categoryId |
| Brand | VERIFIED — string field only |
| Purchase cost | PARTIAL — PO line `unitCost`; Product Hub shows last received cost; no product-level cost master |
| Selling price | VERIFIED — StoreSkuSellPrice (store × sku), not on Product |
| Quantity / stock | VERIFIED — InventoryBalance for stocked only |
| Warehouse / store | Store via PSC; warehouse via inventory/sales headers |
| Unit of measure / quantity mode | VERIFIED — unitLabel, QuantityMode |
| Inventory valuation / movement history | Movements VERIFIED; valuation report **not implemented** |

---

## 3. Service-related implementation findings

### 3.1 No first-class Service entity (VERIFIED)

Repository search found:

- **No** Prisma `Service` model, `isService`, `itemType`, `lineType`, or fee/charge entity.
- **No** order-line discriminator column.
- Narrative/tests use names like `"Service fee"`, SKU `SVC-1` / `"Install"` as **non_stocked products**.

### 3.2 Existing non-stock mechanism (VERIFIED)

`Product.type = non_stocked` is the only non-inventory sellable discriminator:

- Commitment allows **sale** and **purchase** for non_stocked; blocks **transfer** and **stock_in** (`commitment-eligibility.ts` 102–109).
- Inventory physical gate rejects movements (`inventory-commands.ts` 84–88).
- POS search returns `stocked: false`, `available: null` (`pos-product-search.ts`).
- POS checkout skips reserve/consume when `productType !== "stocked"` (`pos-checkout.ts` 549–551).
- Counter order confirm/fulfil similarly skip stock for non-stocked (`order-commands.ts`; tests D-2).
- Import aliases `service` / `digital` → `non_stocked`.

**Domain docs:** `docs/PRODUCTS_DOMAIN_SPECIFICATION.md` §11.1 states non_stocked “may still be sellable” (services/fees). §11.2 text claiming non_stocked cannot sell is **stale** relative to Phase 6+ code and `PRODUCTS_DOMAIN_IMPLEMENTATION_LOG.md`.

### 3.3 Does `non_stocked` satisfy independent service catalogue requirements?

| Client constraint | Met? | Evidence |
|-------------------|------|----------|
| No inventory balance / movements on sale | **Yes** | Skip stock path; physical gate |
| Creatable / priced / sold without stock | **Yes** (as Product) | Commitment + StoreSkuSellPrice + POS |
| Without a Product record | **No** | Always Product + Sku |
| Without SKU / barcode expectation | **No** | Sku always created; barcodes allowed |
| Without warehouse association | **No** | `SalesOrder.warehouseId` required (schema 675) |
| Independent of product catalogue UI/lifecycle | **No** | Same APIs, forms, permissions (`catalog.*`) |
| No product↔service coupling / recipes | **Yes** (absent) | No BOM/recipe models exist |

**Verdict (VERIFIED + INFERRED):** `non_stocked` is a **stockability flag on Product**, not an independent service catalogue. It adequately isolates inventory behaviour for sellable non-goods, but does **not** meet the client’s decoupling requirements.

---

## 4. POS and sales lifecycle

### 4.1 Flow (VERIFIED)

```
Till search (GET /api/pos/products)
  → Cart (client CartLine by skuId)
  → POST /api/pos/checkout { lines:[{skuId,quantity}], payment…, idempotencyKey }
  → completePosSale (single $transaction)
      → resolve StoreSkuSellPrice
      → commitment/sellability
      → create SalesOrder FULFILLED + SalesOrderLine(s)
      → stocked only: opening → reserve → consume (SALE)
      → payment + receiptNumber
  → PosReceipt / history reprint
```

Key files:

- UI: `components/pos/TillWorkspace.tsx` (CartLine 40–50; checkout payload sends skuId+qty only)
- Search: `server/pos/pos-product-search.ts`
- Checkout: `server/pos/pos-checkout.ts` `completePosSale`
- Schema validation: `lib/validations/pos.ts` (no client unitPrice)
- Receipt: `components/pos/PosReceipt.tsx`
- History: `server/pos/pos-queries.ts`

### 4.2 Answers to audit questions (evidence-based)

| # | Question | Answer |
|---|----------|--------|
| 1 | Cart representation | `CartLine` keyed by `skuId` + display/stock flags |
| 2 | Assumes physical product? | **No** — `stocked` flag; stock gates only when stocked |
| 3 | Order line requires product ID? | Requires **`skuId`** (not productId); product via Sku |
| 4 | Price resolve/validate | Server `resolveAuthoritativeLinePrices` from `StoreSkuSellPrice` |
| 5 | Stock availability | UX for stocked; server via reserve for stocked only |
| 6 | Inventory deduction | `consumeReservedStock` SALE; skipped for non_stocked |
| 7 | Mixed item types in one sale? | **Yes** — stocked + non_stocked SKUs |
| 8 | SalesOrder for products + services? | Same structure for both as SKU lines; no service entity |
| 9 | Receipt distinguishes types? | **No** |
| 10 | Reports separate product vs service? | **No** |
| 11 | Services need checkout changes? | Reuse non_stocked: minimal. True independent Service: **yes** |
| 12 | Cancel/return inventory? | **POS:** no cancel/return. Counter cancel blocked for POS channel. No RETURN movement type |

### 4.3 Cart / line assumptions that constrain services (VERIFIED)

- Checkout body requires `skuId` per line.
- Sale header requires `warehouseId`.
- Unique `(orderId, skuId)` — one line per SKU per order.
- Idempotency: `(storeId, idempotencyKey)` + payload hash (`pos-idempotency.ts`).

---

## 5. Inventory integration

### 5.1 Models (VERIFIED)

`Warehouse`, `InventoryBalance` (warehouse × sku), `StockMovement` (append-only; types include `SALE`), `StockTransfer` / `StockTransferLine`.

### 5.2 Where inventory is invoked on sale (VERIFIED)

| Path | Stocked | Non-stocked |
|------|---------|-------------|
| POS `completePosSale` | reserve + consume SALE | skipped |
| Counter confirm | reserve | skipped |
| Counter fulfil | consume SALE | skipped |
| Counter cancel (confirmed) | release reserve | N/A |

Inventory operations are keyed by **skuId + warehouseId**, gated by **Product.type**. They are not invoked for generic “order line” without a stocked product type.

**Risk if services stay as Products:** accidental type flip to `stocked`, purchasable non_stocked creating confusing PO lines, operators managing services inside product hub/inventory-adjacent UIs.

---

## 6. Reporting and analytics

### 6.1 What exists (VERIFIED)

| Surface | Capability |
|---------|------------|
| Overview dashboard | Today’s revenue, payment split, top SKUs by qty/value — **no** `Product.type` |
| POS sales history | Receipt list/detail — **no** type |
| Inventory charts | Stub (`InventoryDashboardCharts.tsx`) |
| Inventory valuation / GP / COGS | **Not implemented** |

Sales revenue is Σ(qty × unitPrice) − discount. Stock movements are quantity-only (no cost journal).

### 6.2 Product vs service separation

**Cannot** today without joining `Product.type` (and nothing does). No dedicated service sales report.

---

## 7. Security and tenancy

### 7.1 Isolation (VERIFIED)

- Catalogue: `resolveCatalogueContext` — store → org; requires `catalog.read`/`catalog.write`.
- POS: session + `canInStore(..., "pos.checkout")`.
- Inventory: `canInStore` + warehouse/store/org checks.
- Product queries scoped by `organizationId`.

### 7.2 Permissions (VERIFIED)

`lib/tenancy/organization-permissions.ts`:

| Permission | OWNER/ADMIN | OPERATOR |
|------------|:-----------:|:--------:|
| `catalog.read` | ✓ | ✓ |
| `catalog.write` | ✓ | ✗ |
| `stock.*` | ✓ | ✓ |
| `orders.*` | ✓ | ✓ |
| `pos.checkout` | ✓ | ✓ |
| `pricing.*` | ✓ | ✓ |

Non_stocked and stocked share the **same** auth path. No `audit` product feature / AuditLog model for catalogue changes.

---

## 8. Verified gaps and risks

| ID | Gap / risk | Class |
|----|------------|-------|
| G1 | No independent Service catalogue entity | VERIFIED |
| G2 | Every sellable requires Product + Sku | VERIFIED |
| G3 | Every SalesOrder requires warehouseId, including non-stock-only sales | VERIFIED |
| G4 | Receipts/reports do not distinguish stocked vs non_stocked | VERIFIED |
| G5 | Services live in product UI; easy to confuse with merchandise | VERIFIED |
| G6 | `non_stocked` remains purchasable by default (`isPurchasable` default true) — odd for beauty services | VERIFIED |
| G7 | No inventory valuation / product COGS / GP reporting | VERIFIED |
| G8 | No POS returns/voids — historical SALE stock irreversible via POS | VERIFIED |
| G9 | Stale docs (§11.2, early POS barcode claims) risk wrong design decisions | VERIFIED |
| G10 | Unique `(orderId, skuId)` and sku-only lines block SKU-less service lines without schema change | VERIFIED |
| R1 | Extending `non_stocked` as “services” would violate client decoupling and hide inventory-domain assumptions | INFERRED |
| R2 | Setup-agent / product import treating `service` as non_stocked product may conflict with future Service entity | INFERRED |

---

## 9. Working-tree note

At audit start, uncommitted work existed (setup-agent, nav, schema edits). **This audit did not modify application code, schema, migrations, or the database.** Documentation under `docs/architecture/product-service-catalogue/` is additive only.
