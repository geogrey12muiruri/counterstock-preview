# Purchasing Phase 1 (Feature 4)

Store-scoped suppliers and purchase orders that receive into inventory through
the existing stock mutation path.

## Ownership

```text
Store
 ├── Supplier (master record)
 └── PurchaseOrder
       ├── supplierId + warehouseId (single receive destination)
       ├── PurchaseOrderLine (skuId, quantityOrdered, unitCost)
       └── PurchaseReceipt
             └── PurchaseReceiptLine
                   └── applyStockChange → RECEIPT movement
```

Purchasing owns documents. Inventory owns balances and movements.

## Lifecycle

```text
DRAFT → ORDERED → PARTIALLY_RECEIVED → RECEIVED
  │         │              │
  └────→ CANCELLED ←───────┘
```

| Status | Stock effect |
|--------|----------------|
| `DRAFT` | None (editable) |
| `ORDERED` | None — ordering does not mutate inventory |
| Receive | `RECEIPT` via `receiveStockInTx` / `applyStockChange` |
| `CANCELLED` after partial | Keeps received stock; closes remaining |

`remaining = ordered − sum(receipt lines)`. Over-receive is rejected.

## Cost

`PurchaseOrderLine.unitCost` is the transactional purchase cost (`Decimal(18,4)`).
No `Sku.cost` / `Product.cost`. Does not update `StoreSkuSellPrice`.

## Auth

| Action | Gate |
|--------|------|
| Suppliers / PO read | `purchasing.read` + `canInStore` |
| Supplier CRUD, draft/order/cancel | `purchasing.write` + `canInStore` |
| Receive against PO | `purchasing.write` + `stock.write` + `canInStore` |
| Ad-hoc inventory receive | unchanged `stock.write` only |

## Domain

| Area | Path |
|------|------|
| Suppliers | `server/suppliers/supplier-service.ts` |
| PO commands | `server/purchasing/purchase-order-commands.ts` |
| PO queries | `server/purchasing/purchase-order-queries.ts` |
| Tx receipt helper | `receiveStockInTx` in `server/inventory/inventory-commands.ts` |

Stock movements for PO receipts use `referenceType=purchase_receipt` and
`referenceId=<PurchaseReceipt.id>`.

**OPENING_REQUIRED** still applies before PO receive.

## UI

- `/workspace/suppliers`
- `/workspace/purchasing` · `/workspace/purchasing/[id]`

Product Hub shows last received unit cost + open PO count (composition only).

## Explicitly deferred

Supplier portal, global suppliers, SupplierSku, multi-warehouse receive,
approvals, on-order inventory, over-receive, returns, AP/invoices/payments,
COGS/valuation, auto-reorder, cost→sell-price.
