-- M4 (Release 1, full): StoreSkuSellPrice.organizationId + CHECK unitPrice > 0.
-- Backfilled from Sku, verified against Store, then NOT NULL and the
-- single-column FKs are replaced by composite FKs that include the org.
-- Non-positive prices abort the migration; they are never rewritten.

-- Pre-checks.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "StoreSkuSellPrice" x
    JOIN "Sku" k ON k."id" = x."skuId"
    JOIN "Store" s ON s."id" = x."storeId"
    WHERE k."organizationId" <> s."organizationId"
  ) THEN
    RAISE EXCEPTION 'M4 aborted: StoreSkuSellPrice rows link a SKU and a store from different organizations';
  END IF;
  IF EXISTS (SELECT 1 FROM "StoreSkuSellPrice" WHERE "unitPrice" <= 0) THEN
    RAISE EXCEPTION 'M4 aborted: StoreSkuSellPrice rows with unitPrice <= 0 require a business decision';
  END IF;
END $$;

ALTER TABLE "StoreSkuSellPrice" ADD COLUMN "organizationId" TEXT;

UPDATE "StoreSkuSellPrice" x
SET "organizationId" = k."organizationId"
FROM "Sku" k
WHERE k."id" = x."skuId";

-- Post-check: backfill complete.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "StoreSkuSellPrice" WHERE "organizationId" IS NULL) THEN
    RAISE EXCEPTION 'M4 aborted: StoreSkuSellPrice.organizationId backfill incomplete';
  END IF;
END $$;

ALTER TABLE "StoreSkuSellPrice" ALTER COLUMN "organizationId" SET NOT NULL;

CREATE INDEX "StoreSkuSellPrice_organizationId_idx" ON "StoreSkuSellPrice"("organizationId");

ALTER TABLE "StoreSkuSellPrice" ADD CONSTRAINT "StoreSkuSellPrice_storeId_organizationId_fkey"
  FOREIGN KEY ("storeId", "organizationId") REFERENCES "Store"("id", "organizationId")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StoreSkuSellPrice" ADD CONSTRAINT "StoreSkuSellPrice_skuId_organizationId_fkey"
  FOREIGN KEY ("skuId", "organizationId") REFERENCES "Sku"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StoreSkuSellPrice" ADD CONSTRAINT "StoreSkuSellPrice_unitPrice_positive"
  CHECK ("unitPrice" > 0);

-- The composite FKs subsume the single-column FKs.
ALTER TABLE "StoreSkuSellPrice" DROP CONSTRAINT "StoreSkuSellPrice_skuId_fkey";
ALTER TABLE "StoreSkuSellPrice" DROP CONSTRAINT "StoreSkuSellPrice_storeId_fkey";
