# Product Hub

Composition read of existing catalogue + inventory domains into one product workspace.

**Route:** `/workspace/products/[id]`

**Status:** Feature 2 implemented.

## Boundaries

```text
Global Product / SKU / Category
        ↓
ProductStoreConfiguration (store enablement)
        ↓
StoreSkuSellPrice (active-store current sell price)
        ↓
Purchasing signals (last received cost + open PO count)
        ↓
InventoryBalance + StockMovement (active-store warehouses)
```

The hub **does not** own quantities or pricing mutations. Totals and warehouse
rows are derived from `InventoryBalance`. Current price is composed from
`StoreSkuSellPrice` via the pricing domain. History is paginated
`StockMovement` for the product’s SKU in the **active store**.

## Auth

| Section | Gate |
|---------|------|
| Product identity | `catalog.read` |
| Store availability rows | `canInStore(…, "catalog.read", storeId)` per config |
| Current sell price | `canInStore(…, "pricing.read" / "pricing.write", activeStoreId)` |
| Purchasing signals | `canInStore(…, "purchasing.read", activeStoreId)` |
| Inventory + history | `canInStore(…, "stock.read", activeStoreId)` |

Active store cookie is a **lens**, not a security boundary.

## Out of scope

Purchase-order workspace redesign, suppliers management UI inside the hub,
invoices, returns, POS, cross-store inventory rollup as default, product-level
quantity fields, price history, full purchase history in the hub.

Sell **transaction** price remains on **sales order lines**. Current store
default lives on `StoreSkuSellPrice` — see [`PRICING_PHASE1.md`](./PRICING_PHASE1.md).
Purchase cost lives on `PurchaseOrderLine.unitCost` — see
[`PURCHASING_PHASE1.md`](./PURCHASING_PHASE1.md).

## Domain entry

`getProductHubDetail` in `server/catalogue/product-hub-query.ts`.
Pricing mutations: `server/pricing/pricing-service.ts`.
Purchasing documents: `server/purchasing/*`.
