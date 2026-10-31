-- M3 (Release 1, full): ProductStoreConfiguration.organizationId.
-- Backfilled from Product, verified against Store, then NOT NULL and the
-- single-column FKs are replaced by composite FKs that include the org.
-- No row is modified other than setting the new column; no data is deleted.

-- Pre-check: product and store must already belong to the same organization.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "ProductStoreConfiguration" c
    JOIN "Product" p ON p."id" = c."productId"
    JOIN "Store" s ON s."id" = c."storeId"
    WHERE p."organizationId" <> s."organizationId"
  ) THEN
    RAISE EXCEPTION 'M3 aborted: ProductStoreConfiguration rows link a product and a store from different organizations';
  END IF;
END $$;

ALTER TABLE "ProductStoreConfiguration" ADD COLUMN "organizationId" TEXT;

UPDATE "ProductStoreConfiguration" c
SET "organizationId" = p."organizationId"
FROM "Product" p
WHERE p."id" = c."productId";

-- Post-check: backfill complete.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "ProductStoreConfiguration" WHERE "organizationId" IS NULL) THEN
    RAISE EXCEPTION 'M3 aborted: ProductStoreConfiguration.organizationId backfill incomplete';
  END IF;
END $$;

ALTER TABLE "ProductStoreConfiguration" ALTER COLUMN "organizationId" SET NOT NULL;

CREATE INDEX "ProductStoreConfiguration_organizationId_idx" ON "ProductStoreConfiguration"("organizationId");

ALTER TABLE "ProductStoreConfiguration" ADD CONSTRAINT "ProductStoreConfiguration_productId_organizationId_fkey"
  FOREIGN KEY ("productId", "organizationId") REFERENCES "Product"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProductStoreConfiguration" ADD CONSTRAINT "ProductStoreConfiguration_storeId_organizationId_fkey"
  FOREIGN KEY ("storeId", "organizationId") REFERENCES "Store"("id", "organizationId")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- The composite FKs subsume the single-column FKs.
ALTER TABLE "ProductStoreConfiguration" DROP CONSTRAINT "ProductStoreConfiguration_productId_fkey";
ALTER TABLE "ProductStoreConfiguration" DROP CONSTRAINT "ProductStoreConfiguration_storeId_fkey";
