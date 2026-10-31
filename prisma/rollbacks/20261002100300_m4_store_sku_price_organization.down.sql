-- Manual rollback for M4. Not applied by `prisma migrate`.
-- After running, delete the M4 row from "_prisma_migrations" and revert schema.prisma.
ALTER TABLE "StoreSkuSellPrice" ADD CONSTRAINT "StoreSkuSellPrice_skuId_fkey"
  FOREIGN KEY ("skuId") REFERENCES "Sku"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StoreSkuSellPrice" ADD CONSTRAINT "StoreSkuSellPrice_storeId_fkey"
  FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StoreSkuSellPrice" DROP CONSTRAINT "StoreSkuSellPrice_unitPrice_positive";
ALTER TABLE "StoreSkuSellPrice" DROP CONSTRAINT "StoreSkuSellPrice_skuId_organizationId_fkey";
ALTER TABLE "StoreSkuSellPrice" DROP CONSTRAINT "StoreSkuSellPrice_storeId_organizationId_fkey";
DROP INDEX "StoreSkuSellPrice_organizationId_idx";
ALTER TABLE "StoreSkuSellPrice" DROP COLUMN "organizationId";
