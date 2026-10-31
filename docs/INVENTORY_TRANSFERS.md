# Inventory transfers

Same-store inter-warehouse stock moves with an honest ledger lifecycle.

**Status:** Implemented (robust first slice).

## Lifecycle

```
DRAFT → IN_TRANSIT (ship) → COMPLETED (receive)
  └─ CANCELLED (from draft: no stock; from in-transit: restock source)
```

| Step | Stock effect |
|------|----------------|
| Create / edit draft | None |
| Ship | `TRANSFER_OUT` at source (−qty); `quantityShipped` locked |
| Receive | `TRANSFER_IN` at destination (+qty); requires prior **opening** at dest |
| Cancel draft | Status only |
| Cancel in-transit | `TRANSFER_IN` back to source (restock), then cancelled |

Movements use `referenceType=stock_transfer` and `referenceId=<transferId>`.

## Rules

- Source ≠ destination; both warehouses **active** and same `storeId`
- Multi-line; unique SKU per transfer; integer qty &gt; 0
- Ship checks **available** = on-hand − reserved
- Product must be active, stockable, enabled for the store
- Receive: full shipped qty only (no partial receive this slice)
- Completed transfers are immutable

## Commands & API

| Command | API |
|---------|-----|
| `createTransfer` | `POST /api/inventory/transfers` |
| `updateDraftTransfer` | `PATCH /api/inventory/transfers/[id]` |
| `shipTransfer` | `POST /api/inventory/transfers/[id]/ship` |
| `receiveTransfer` | `POST /api/inventory/transfers/[id]/receive` |
| `cancelTransfer` | `POST /api/inventory/transfers/[id]/cancel` |
| List / detail | `GET /api/inventory/transfers`, `GET …/[id]` |

UI: `/workspace/transfers` · `/workspace/transfers/[id]`

## Domain layout

```
server/inventory/transfer-commands.ts
server/inventory/transfer-queries.ts
```

## Out of scope (deferred)

Cross-store transfers, partial receive, in-transit warehouse entity, approvals, transfer CSV import, sales/POS.
