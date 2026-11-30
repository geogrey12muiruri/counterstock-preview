# G26 — Read-Only Inventory Integrity Checker

| Field | Value |
|---|---|
| **Date** | 2026-11-08 |
| **Scope** | Detection only (addendum G26 / audit G3) |
| **Status** | Implemented |

---

## Goal

Provide a supported, store-scoped **read-only** scan that surfaces balance ↔ movement ↔ reservation anomalies. No auto-repair, no movement edits, no balance patches through this path.

## Checks

| Code | Meaning |
|---|---|
| `ON_HAND_VS_MOVEMENTS` | `InventoryBalance.quantityOnHand` ≠ `SUM(StockMovement.quantityDelta)` |
| `RESERVED_VS_CONFIRMED_ORDERS` | `quantityReserved` ≠ sum of CONFIRMED sales lines for WH×SKU |
| `DUPLICATE_OPENING_STOCK` | More than one `OPENING_STOCK` for WH×SKU (G1 fallout) |
| `MOVEMENT_CHAIN_BREAK` | `quantityAfter ≠ quantityBefore + quantityDelta` on a movement |
| `ORPHAN_MOVEMENTS_NO_BALANCE` | Non-zero movement sum with no balance row |
| `RESERVED_ON_INACTIVE_WAREHOUSE` | Reserved qty on an inactive warehouse (warning) |

## API

`GET /api/inventory/integrity?warehouseId=&limit=&skipMovementChain=`

- Active store from workspace cookie  
- Permission: `stock.read`  
- Response: `{ report }` with `findings`, `summary`, `truncated`

## Modules

| File | Role |
|---|---|
| `server/inventory/inventory-integrity.ts` | Pure finders + scan |
| `server/inventory/inventory-integrity-service.ts` | Auth / store scoping |
| `app/api/inventory/integrity/route.ts` | HTTP entry |

## Recovery policy (out of band)

Findings are diagnostic. Remediation remains a separate, approved process — prefer compensating adjustments through the inventory engine; never delete ledger history via this tool.

## Tests

- `inventory-integrity.test.ts` — pure comparisons  
- `inventory-integrity.postgres.test.ts` — clean scan, on-hand drift, reserved drift, cross-store reject  
