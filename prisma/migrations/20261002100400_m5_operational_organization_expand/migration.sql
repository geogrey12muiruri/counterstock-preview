-- M5 (Release 1, expand): nullable organizationId on operational tables and
-- StockTransfer.storeId, backfilled from Store via the owning warehouse or
-- document. NOT NULL and composite FKs are the Release 2 contract (M7).
-- Aborts on cross-organization or cross-store data; nothing is reassigned.

-- Pre-checks.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "StockTransfer" t
    JOIN "Warehouse" fw ON fw."id" = t."fromWarehouseId"
    JOIN "Warehouse" tw ON tw."id" = t."toWarehouseId"
    WHERE fw."storeId" <> tw."storeId"
  ) THEN
    RAISE EXCEPTION 'M5 aborted: StockTransfer rows span two stores';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "InventoryBalance" b
    JOIN "Warehouse" w ON w."id" = b."warehouseId"
    JOIN "Store" s ON s."id" = w."storeId"
    JOIN "Sku" k ON k."id" = b."skuId"
    WHERE k."organizationId" <> s."organizationId"
  ) THEN
    RAISE EXCEPTION 'M5 aborted: InventoryBalance rows hold a SKU from another organization';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "StockMovement" m
    JOIN "Warehouse" w ON w."id" = m."warehouseId"
    JOIN "Store" s ON s."id" = w."storeId"
    JOIN "Sku" k ON k."id" = m."skuId"
    WHERE k."organizationId" <> s."organizationId"
  ) THEN
    RAISE EXCEPTION 'M5 aborted: StockMovement rows reference a SKU from another organization';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "SalesOrderLine" l
    JOIN "SalesOrder" o ON o."id" = l."orderId"
    JOIN "Store" s ON s."id" = o."storeId"
    JOIN "Sku" k ON k."id" = l."skuId"
    WHERE k."organizationId" <> s."organizationId"
  ) THEN
    RAISE EXCEPTION 'M5 aborted: SalesOrderLine rows reference a SKU from another organization';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "PurchaseOrderLine" l
    JOIN "PurchaseOrder" o ON o."id" = l."purchaseOrderId"
    JOIN "Store" s ON s."id" = o."storeId"
    JOIN "Sku" k ON k."id" = l."skuId"
    WHERE k."organizationId" <> s."organizationId"
  ) THEN
    RAISE EXCEPTION 'M5 aborted: PurchaseOrderLine rows reference a SKU from another organization';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "StockTransferLine" l
    JOIN "StockTransfer" t ON t."id" = l."transferId"
    JOIN "Warehouse" w ON w."id" = t."fromWarehouseId"
    JOIN "Store" s ON s."id" = w."storeId"
    JOIN "Sku" k ON k."id" = l."skuId"
    WHERE k."organizationId" <> s."organizationId"
  ) THEN
    RAISE EXCEPTION 'M5 aborted: StockTransferLine rows reference a SKU from another organization';
  END IF;
END $$;

ALTER TABLE "InventoryBalance" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "StockMovement" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "SalesOrder" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "SalesOrderLine" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "PurchaseOrder" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "PurchaseOrderLine" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "StockTransfer" ADD COLUMN "organizationId" TEXT, ADD COLUMN "storeId" TEXT;
ALTER TABLE "StockTransferLine" ADD COLUMN "organizationId" TEXT;

UPDATE "InventoryBalance" b
SET "organizationId" = s."organizationId"
FROM "Warehouse" w JOIN "Store" s ON s."id" = w."storeId"
WHERE w."id" = b."warehouseId";

UPDATE "StockMovement" m
SET "organizationId" = s."organizationId"
FROM "Warehouse" w JOIN "Store" s ON s."id" = w."storeId"
WHERE w."id" = m."warehouseId";

UPDATE "SalesOrder" o
SET "organizationId" = s."organizationId"
FROM "Store" s
WHERE s."id" = o."storeId";

UPDATE "SalesOrderLine" l
SET "organizationId" = o."organizationId"
FROM "SalesOrder" o
WHERE o."id" = l."orderId";

UPDATE "PurchaseOrder" o
SET "organizationId" = s."organizationId"
FROM "Store" s
WHERE s."id" = o."storeId";

UPDATE "PurchaseOrderLine" l
SET "organizationId" = o."organizationId"
FROM "PurchaseOrder" o
WHERE o."id" = l."purchaseOrderId";

UPDATE "StockTransfer" t
SET "storeId" = w."storeId", "organizationId" = s."organizationId"
FROM "Warehouse" w JOIN "Store" s ON s."id" = w."storeId"
WHERE w."id" = t."fromWarehouseId";

UPDATE "StockTransferLine" l
SET "organizationId" = t."organizationId"
FROM "StockTransfer" t
WHERE t."id" = l."transferId";

-- Post-check: backfill complete.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "InventoryBalance" WHERE "organizationId" IS NULL)
    OR EXISTS (SELECT 1 FROM "StockMovement" WHERE "organizationId" IS NULL)
    OR EXISTS (SELECT 1 FROM "SalesOrder" WHERE "organizationId" IS NULL)
    OR EXISTS (SELECT 1 FROM "SalesOrderLine" WHERE "organizationId" IS NULL)
    OR EXISTS (SELECT 1 FROM "PurchaseOrder" WHERE "organizationId" IS NULL)
    OR EXISTS (SELECT 1 FROM "PurchaseOrderLine" WHERE "organizationId" IS NULL)
    OR EXISTS (SELECT 1 FROM "StockTransfer" WHERE "organizationId" IS NULL OR "storeId" IS NULL)
    OR EXISTS (SELECT 1 FROM "StockTransferLine" WHERE "organizationId" IS NULL)
  THEN
    RAISE EXCEPTION 'M5 aborted: operational organizationId backfill incomplete';
  END IF;
END $$;
