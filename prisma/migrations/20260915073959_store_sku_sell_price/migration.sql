-- CreateTable
CREATE TABLE "StoreSkuSellPrice" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,
    "unitPrice" DECIMAL(18,4) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreSkuSellPrice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StoreSkuSellPrice_skuId_idx" ON "StoreSkuSellPrice"("skuId");

-- CreateIndex
CREATE INDEX "StoreSkuSellPrice_storeId_idx" ON "StoreSkuSellPrice"("storeId");

-- CreateIndex
CREATE UNIQUE INDEX "StoreSkuSellPrice_storeId_skuId_key" ON "StoreSkuSellPrice"("storeId", "skuId");

-- AddForeignKey
ALTER TABLE "StoreSkuSellPrice" ADD CONSTRAINT "StoreSkuSellPrice_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreSkuSellPrice" ADD CONSTRAINT "StoreSkuSellPrice_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "Sku"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
