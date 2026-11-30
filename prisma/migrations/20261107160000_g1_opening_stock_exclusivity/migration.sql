-- G1 (Inventory Reliability): at most one OPENING_STOCK per (warehouseId, skuId).
-- SQL-owned partial unique index (not expressible as Prisma @@unique with a filter).
--
-- Precondition: abort if duplicate openings already exist. Do NOT delete/merge rows.
-- Operator read-only detection (run before migrate):
--   See prisma/verification/g1_opening_stock_duplicates.sql

DO $$
DECLARE
  dup_count bigint;
  sample text;
BEGIN
  SELECT COUNT(*) INTO dup_count
  FROM (
    SELECT 1
    FROM "StockMovement"
    WHERE "movementType" = 'OPENING_STOCK'
    GROUP BY "warehouseId", "skuId"
    HAVING COUNT(*) > 1
  ) d;

  IF dup_count > 0 THEN
    SELECT string_agg(
      format('warehouseId=%s skuId=%s count=%s', "warehouseId", "skuId", cnt),
      '; '
      ORDER BY "warehouseId", "skuId"
    )
    INTO sample
    FROM (
      SELECT "warehouseId", "skuId", COUNT(*)::text AS cnt
      FROM "StockMovement"
      WHERE "movementType" = 'OPENING_STOCK'
      GROUP BY "warehouseId", "skuId"
      HAVING COUNT(*) > 1
      LIMIT 20
    ) x;

    RAISE EXCEPTION
      'G1 aborted: % warehouse×SKU pair(s) have duplicate OPENING_STOCK movements. Do not auto-repair. Investigate and reconcile, then re-run. Sample: %',
      dup_count,
      COALESCE(sample, '(none)');
  END IF;
END $$;

CREATE UNIQUE INDEX "StockMovement_opening_stock_warehouse_sku_key"
  ON "StockMovement" ("warehouseId", "skuId")
  WHERE "movementType" = 'OPENING_STOCK';
