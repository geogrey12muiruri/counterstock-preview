# G1 — Opening Stock Exclusivity (Implementation Note)

| Field | Value |
|---|---|
| **Status** | Implemented in codebase — **migration not applied** by the implementing agent |
| **Decision** | D-G1 Option C (approved) |
| **Date** | 2026-11-07 |

## Invariant

A `(warehouseId, skuId)` pair may have **at most one** `StockMovement` with `movementType = OPENING_STOCK`.

Subsequent attempts return domain error **`OPENING_ALREADY_SET`** (HTTP 409).

Applies to every caller of `initializeOpeningStock` (manual API, inventory import opening mode, onboarding, setup-agent wrappers).

## Enforcement

### Application

`applyStockChange` for `OPENING_STOCK`:

1. `lockInventoryBalance` — `INSERT … ON CONFLICT DO NOTHING` then `SELECT … FOR UPDATE` on the balance row.
2. `assertOpeningStockNotYetSet` under that lock.
3. Insert movement + update on-hand.

`initializeOpeningStock` maps unique violations of the G1 index to `OPENING_ALREADY_SET` via `isOpeningStockUniqueViolation` (index-name scoped — not all P2002).

### Database

Migration `20261107160000_g1_opening_stock_exclusivity`:

- Precondition aborts if duplicate openings exist (no auto-repair).
- Creates partial unique index `StockMovement_opening_stock_warehouse_sku_key` on `("warehouseId", "skuId") WHERE "movementType" = 'OPENING_STOCK'`.

### Absent-balance concurrency

`SELECT … FOR UPDATE` cannot lock a missing row. `lockInventoryBalance({ ensureRow: true })` first ensures a durable `InventoryBalance` row exists (0/0), then locks it. Concurrent openers therefore serialize on the same balance row; the loser observes the winner’s opening (or hits the unique index) and returns `OPENING_ALREADY_SET`.

The unique index remains the final guarantee against races and non-application writers.

## Operator duplicate detection (read-only)

```sql
-- prisma/verification/g1_opening_stock_duplicates.sql
```

Run before applying the migration. If rows are returned, investigate and reconcile under a separate approved plan — do not delete movements silently.

## Out of scope

G23 import batch reliability, G24 warehouse deactivation, G5 tracking policy, valuation, returns, etc.
