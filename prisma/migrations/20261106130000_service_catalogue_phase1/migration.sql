-- Phase 1: Service catalogue foundation + typed sales-line expansion (PRODUCT-only writes).
-- Does NOT null warehouseId / skuId; does NOT allow SERVICE line shapes yet.
-- SQL-owned CHECKs (not representable as Prisma @@check in this project).
-- Partial unique indexes for SERVICE land in Phase 4 with the widened CHECK.

-- Enums
CREATE TYPE "ServiceStatus" AS ENUM ('active', 'inactive');
CREATE TYPE "SalesOrderLineKind" AS ENUM ('PRODUCT', 'SERVICE');

-- Service catalogue
CREATE TABLE "Service" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "ServiceStatus" NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Service_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Service_id_organizationId_key" ON "Service"("id", "organizationId");
CREATE UNIQUE INDEX "Service_organizationId_code_key" ON "Service"("organizationId", "code");
CREATE INDEX "Service_organizationId_idx" ON "Service"("organizationId");
CREATE INDEX "Service_organizationId_status_idx" ON "Service"("organizationId", "status");
CREATE INDEX "Service_organizationId_name_idx" ON "Service"("organizationId", "name");

ALTER TABLE "Service" ADD CONSTRAINT "Service_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Store Service configuration (D-CFG)
CREATE TABLE "StoreServiceConfiguration" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "salesEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreServiceConfiguration_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StoreServiceConfiguration_storeId_serviceId_key"
  ON "StoreServiceConfiguration"("storeId", "serviceId");
CREATE INDEX "StoreServiceConfiguration_storeId_idx" ON "StoreServiceConfiguration"("storeId");
CREATE INDEX "StoreServiceConfiguration_serviceId_idx" ON "StoreServiceConfiguration"("serviceId");
CREATE INDEX "StoreServiceConfiguration_organizationId_idx" ON "StoreServiceConfiguration"("organizationId");

ALTER TABLE "StoreServiceConfiguration" ADD CONSTRAINT "StoreServiceConfiguration_storeId_organizationId_fkey"
  FOREIGN KEY ("storeId", "organizationId") REFERENCES "Store"("id", "organizationId")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StoreServiceConfiguration" ADD CONSTRAINT "StoreServiceConfiguration_serviceId_organizationId_fkey"
  FOREIGN KEY ("serviceId", "organizationId") REFERENCES "Service"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Store Service sell price (D-PRICE)
CREATE TABLE "StoreServiceSellPrice" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "unitPrice" DECIMAL(18,4) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreServiceSellPrice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StoreServiceSellPrice_storeId_serviceId_key"
  ON "StoreServiceSellPrice"("storeId", "serviceId");
CREATE INDEX "StoreServiceSellPrice_storeId_idx" ON "StoreServiceSellPrice"("storeId");
CREATE INDEX "StoreServiceSellPrice_serviceId_idx" ON "StoreServiceSellPrice"("serviceId");
CREATE INDEX "StoreServiceSellPrice_organizationId_idx" ON "StoreServiceSellPrice"("organizationId");

ALTER TABLE "StoreServiceSellPrice" ADD CONSTRAINT "StoreServiceSellPrice_storeId_organizationId_fkey"
  FOREIGN KEY ("storeId", "organizationId") REFERENCES "Store"("id", "organizationId")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StoreServiceSellPrice" ADD CONSTRAINT "StoreServiceSellPrice_serviceId_organizationId_fkey"
  FOREIGN KEY ("serviceId", "organizationId") REFERENCES "Service"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "StoreServiceSellPrice" ADD CONSTRAINT "StoreServiceSellPrice_unitPrice_positive"
  CHECK ("unitPrice" > 0);

-- SalesOrderLine expansion (additive; skuId remains NOT NULL)
ALTER TABLE "SalesOrderLine" ADD COLUMN "lineKind" "SalesOrderLineKind" NOT NULL DEFAULT 'PRODUCT';
ALTER TABLE "SalesOrderLine" ADD COLUMN "serviceId" TEXT;
ALTER TABLE "SalesOrderLine" ADD COLUMN "nameSnapshot" TEXT;
ALTER TABLE "SalesOrderLine" ADD COLUMN "codeSnapshot" TEXT;
ALTER TABLE "SalesOrderLine" ADD COLUMN "unitLabelSnapshot" TEXT;

-- Backfill snapshots from current catalogue (historical fidelity best-effort for existing rows)
UPDATE "SalesOrderLine" sol
SET
  "lineKind" = 'PRODUCT',
  "nameSnapshot" = p."name",
  "codeSnapshot" = k."code",
  "unitLabelSnapshot" = p."unitLabel"
FROM "Sku" k
JOIN "Product" p ON p."id" = k."productId"
WHERE sol."skuId" = k."id";

-- Fail closed if any line lacks snapshots after backfill
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "SalesOrderLine"
    WHERE "nameSnapshot" IS NULL OR "codeSnapshot" IS NULL
  ) THEN
    RAISE EXCEPTION 'Phase 1 aborted: SalesOrderLine snapshot backfill incomplete';
  END IF;
END $$;

ALTER TABLE "SalesOrderLine" ALTER COLUMN "nameSnapshot" SET NOT NULL;
ALTER TABLE "SalesOrderLine" ALTER COLUMN "codeSnapshot" SET NOT NULL;

CREATE INDEX "SalesOrderLine_serviceId_idx" ON "SalesOrderLine"("serviceId");
CREATE INDEX "SalesOrderLine_orderId_lineKind_idx" ON "SalesOrderLine"("orderId", "lineKind");

ALTER TABLE "SalesOrderLine" ADD CONSTRAINT "SalesOrderLine_serviceId_fkey"
  FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Phase 1 integrity: PRODUCT-only line shape (blocks SERVICE writes until Phase 4 widens this CHECK)
ALTER TABLE "SalesOrderLine" ADD CONSTRAINT "SalesOrderLine_phase1_product_only_check"
  CHECK (
    "lineKind" = 'PRODUCT'
    AND "skuId" IS NOT NULL
    AND "serviceId" IS NULL
  );
