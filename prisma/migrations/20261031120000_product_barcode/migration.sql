-- Product barcode associations (org-scoped alternate identifiers for SKUs).

CREATE TYPE "BarcodeSymbology" AS ENUM ('EAN_13', 'EAN_8', 'UPC_A', 'CODE_128', 'OTHER');

CREATE TYPE "BarcodeSource" AS ENUM ('MANUAL', 'CAMERA', 'SCANNER', 'IMPORT');

CREATE TABLE "ProductBarcode" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "symbology" "BarcodeSymbology" NOT NULL DEFAULT 'OTHER',
    "source" "BarcodeSource" NOT NULL DEFAULT 'MANUAL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductBarcode_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProductBarcode_organizationId_value_key" ON "ProductBarcode"("organizationId", "value");

CREATE UNIQUE INDEX "ProductBarcode_id_organizationId_key" ON "ProductBarcode"("id", "organizationId");

CREATE INDEX "ProductBarcode_skuId_idx" ON "ProductBarcode"("skuId");

CREATE INDEX "ProductBarcode_organizationId_skuId_idx" ON "ProductBarcode"("organizationId", "skuId");

ALTER TABLE "ProductBarcode" ADD CONSTRAINT "ProductBarcode_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProductBarcode" ADD CONSTRAINT "ProductBarcode_skuId_organizationId_fkey" FOREIGN KEY ("skuId", "organizationId") REFERENCES "Sku"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
