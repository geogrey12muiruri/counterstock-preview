-- Manual rollback for M3. Not applied by `prisma migrate`.
-- After running, delete the M3 row from "_prisma_migrations" and revert schema.prisma.
ALTER TABLE "ProductStoreConfiguration" ADD CONSTRAINT "ProductStoreConfiguration_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductStoreConfiguration" ADD CONSTRAINT "ProductStoreConfiguration_storeId_fkey"
  FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductStoreConfiguration" DROP CONSTRAINT "ProductStoreConfiguration_productId_organizationId_fkey";
ALTER TABLE "ProductStoreConfiguration" DROP CONSTRAINT "ProductStoreConfiguration_storeId_organizationId_fkey";
DROP INDEX "ProductStoreConfiguration_organizationId_idx";
ALTER TABLE "ProductStoreConfiguration" DROP COLUMN "organizationId";
