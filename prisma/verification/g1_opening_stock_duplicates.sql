-- G1 read-only: list warehouse×SKU pairs with more than one OPENING_STOCK movement.
-- Do not run against production from automated agents without explicit authorization.
-- Safe to run before applying 20261107160000_g1_opening_stock_exclusivity.

SELECT
  "warehouseId",
  "skuId",
  COUNT(*) AS opening_count,
  array_agg("id" ORDER BY "createdAt", "id") AS movement_ids,
  array_agg("quantityDelta" ORDER BY "createdAt", "id") AS quantity_deltas,
  MIN("createdAt") AS first_opening_at,
  MAX("createdAt") AS last_opening_at
FROM "StockMovement"
WHERE "movementType" = 'OPENING_STOCK'
GROUP BY "warehouseId", "skuId"
HAVING COUNT(*) > 1
ORDER BY "warehouseId", "skuId";
