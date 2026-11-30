# G24 — Warehouse Deactivation Safeguards

| Field | Value |
|---|---|
| **Date** | 2026-11-08 |
| **Decision** | D-G24 Option A (block with actionable blockers) |
| **Status** | Implemented in application code (no schema migration required) |

---

## Problem

Soft-deactivating a warehouse (`status → inactive`) previously checked only “at least one active warehouse remains.” Open sales, reservations, transfers, and purchase orders were ignored. Inactive warehouses then fail physical stock gates, leaving stranded reservations and blocked fulfil/cancel/receive paths.

## Behaviour

Before `active → inactive` (via `updateWarehouse` or `deleteWarehouse`):

1. Keep existing last-active-warehouse guard (`LAST_ACTIVE_WAREHOUSE`, 400).
2. Assess open commitments (`assessWarehouseDeactivation`).
3. If any blockers → `409 WAREHOUSE_HAS_OPEN_COMMITMENTS` with `blockers[]` + `details` counts.
4. Otherwise flip status. History and completed documents are untouched. No override.

### Blockers (D-G24 + recommended draft sales)

| Code | Condition |
|---|---|
| `RESERVED_STOCK` | Any `InventoryBalance` with `quantityReserved > 0` |
| `DRAFT_SALES_ORDERS` | Sales orders `DRAFT` on this warehouse |
| `CONFIRMED_SALES_ORDERS` | Sales orders `CONFIRMED` on this warehouse |
| `ORDERED_PURCHASE_ORDERS` | POs `ORDERED` targeting this warehouse |
| `PARTIALLY_RECEIVED_PURCHASE_ORDERS` | POs `PARTIALLY_RECEIVED` |
| `DRAFT_TRANSFERS` | Transfers `DRAFT` as source or destination |
| `IN_TRANSIT_TRANSFERS` | Transfers `IN_TRANSIT` as source or destination |

**Not blocking:** on-hand-only stock, fulfilled/cancelled/completed documents, draft POs (not in approved minimum set).

## Modules

| File | Role |
|---|---|
| `server/inventory/warehouse-deactivation.ts` | Load open work + blocker derivation |
| `server/inventory/warehouse-service.ts` | Gate deactivate paths |
| `app/api/warehouses/[id]/route.ts` | Return `code` / `blockers` / `details` |
| `components/warehouses/WarehouseTable.tsx` | Surface server error in confirm dialog |

## Tests

- `warehouse-deactivation.test.ts` — pure blocker logic  
- `warehouse-service.g24.test.ts` — service gate (mocked)  
- `warehouse-deactivation.postgres.test.ts` — live DB success + confirmed SO + reserved qty  

## Out of scope

G5 tracking honesty, G26 integrity checker, force-deactivate override, rewriting historical movements.
