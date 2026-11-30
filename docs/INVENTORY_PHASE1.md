# Inventory Phase 1 (Stock Core + Import)

Append-only stock ledger (`StockMovement`) updates authoritative balances
(`InventoryBalance`) at grain **Warehouse × Sku**.

**Status:** Phase 3A (stock core) + Phase 3B (import) implemented.

## Non-negotiable constraints

- Grain: `warehouseId` + `skuId` (unique on balance)
- **No** `storeId` on Balance/Movement — derive via `Warehouse.storeId`
- **No** quantity on Product, Sku, Warehouse, or Store
- Opening: quantity **> 0**; at most **one** `OPENING_STOCK` per warehouse×sku
  (**G1:** enforced under balance `FOR UPDATE` in `applyStockChange`, plus SQL partial
  unique index `StockMovement_opening_stock_warehouse_sku_key`; duplicates abort
  migration — see `docs/architecture/inventory-reliability/02-g1-opening-stock-exclusivity.md`
  and `prisma/verification/g1_opening_stock_duplicates.sql`)
- Receive / Adjust: require that opening to already exist (honest lifecycle)
- Movement types Phase 1: `OPENING_STOCK` | `RECEIPT` | `ADJUSTMENT` | `TRANSFER_OUT` | `TRANSFER_IN` | `SALE`

- Authority: `InventoryBalance.quantityOnHand`; before/after are snapshots
- Mutations: single txn lock → read → calc → validate (≥0) → insert movement → update balance via `applyStockChange`
- Integer API / UI; `Decimal(18,4)` storage
- Auth: `stock.read` / `stock.write` + `canInStore`
- Warehouses: soft-deactivate only (no normal hard delete)
- Import commits **only** via `initializeOpeningStock` / `receiveStock` (never PATCH quantity)
- Purchase-order receiving reuses `receiveStockInTx` → `applyStockChange` with
  `referenceType=purchase_receipt` (see [`PURCHASING_PHASE1.md`](./PURCHASING_PHASE1.md))

## Commands

| Command | API |
|---------|-----|
| `initializeOpeningStock` | `POST /api/inventory/opening-stock` |
| `receiveStock` | `POST /api/inventory/receipts` |
| `adjustStock` (delta \| setTo) | `POST /api/inventory/adjustments` |

Reads: `GET /api/inventory`, `GET /api/inventory/[id]`, `GET /api/inventory/[id]/movements`

## Import (Phase 3B)

| Step | API |
|------|-----|
| Template | `GET /api/inventory/import` |
| Preview / map | `POST /api/inventory/import/preview` (JSON or multipart) |
| Commit | `POST /api/inventory/import` |

Canonical columns: `warehouse`, `sku`, `quantity`, `notes?`, `mode?` (`opening` \| `receipt`).  
Default mode: opening. Max **500** rows. Duplicate warehouse+sku in file → **422** (no partial commit of duplicates).  
Movements stamped with `referenceType=inventory_import` + batch `referenceId`.

UI: **Import stock** on `/workspace/inventory`.

## Lifecycle (mutations)

| Product status | Opening | Receive | Adj ↑ | Adj ↓ |
|----------------|---------|---------|-------|-------|
| draft | ❌ | ❌ | ❌ | ❌ |
| active | ✅* | ✅*‡ | ✅*‡ | ✅*‡ |
| inactive / discontinued / archived | ❌ | ❌ | ❌ | ✅†‡ |

\* Also requires stockable, store config enabled, warehouse active.  
† Decrease only. Disabled store config: decrease-only. Inactive warehouse: all blocked. Non-stocked: all blocked.  
‡ Receive/Adjust also require a prior `OPENING_STOCK` for that warehouse×sku (`OPENING_REQUIRED` otherwise).

## Domain layout

```
server/inventory/
  warehouse-service.ts
  inventory-errors.ts
  apply-stock-change.ts
  reserve-stock.ts
  inventory-commands.ts
  inventory-balance-queries.ts
  inventory-import-service.ts
  transfer-commands.ts
lib/inventory/import-columns.ts
```

## Out of scope (still deferred)

Lots/serials, partial receive, returns, POS, full audit bus.
`quantityReserved` is used by sales orders (confirm/fulfill/cancel) —
see [ORDERS_PHASE1.md](./ORDERS_PHASE1.md). Cross-store transfers remain deferred.

See [INVENTORY_TRANSFERS.md](./INVENTORY_TRANSFERS.md) for same-store transfers.
