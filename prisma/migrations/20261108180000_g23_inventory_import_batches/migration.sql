-- G23: Durable inventory import batches + row outcomes.
-- Does not rewrite or delete historical StockMovement rows.
-- Does not invent relationships for pre-G23 inventory_import movements.

-- CreateEnum
CREATE TYPE "InventoryImportBatchStatus" AS ENUM ('STAGED', 'PROCESSING', 'PARTIAL', 'COMPLETED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "InventoryImportRowStatus" AS ENUM ('PENDING', 'INVALID', 'POSTED', 'FAILED_RETRYABLE', 'FAILED_BUSINESS');

-- CreateEnum
CREATE TYPE "InventoryImportMode" AS ENUM ('opening', 'receipt');

-- CreateTable
CREATE TABLE "InventoryImportBatch" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "submissionKey" TEXT NOT NULL,
    "defaultMode" "InventoryImportMode" NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "status" "InventoryImportBatchStatus" NOT NULL DEFAULT 'STAGED',
    "canonicalPayloadJson" JSONB,
    "mappingJson" JSONB,
    "payloadExpiresAt" TIMESTAMP(3) NOT NULL,
    "payloadPurgedAt" TIMESTAMP(3),
    "processingStartedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryImportRow" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "rowKey" TEXT NOT NULL,
    "sourceRowNumber" INTEGER NOT NULL,
    "warehouseText" TEXT NOT NULL,
    "skuText" TEXT NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "mode" "InventoryImportMode" NOT NULL,
    "notes" TEXT,
    "warehouseId" TEXT,
    "skuId" TEXT,
    "status" "InventoryImportRowStatus" NOT NULL DEFAULT 'PENDING',
    "movementId" TEXT,
    "quantityAfter" DECIMAL(18,4),
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "postedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryImportRow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InventoryImportBatch_storeId_submissionKey_key" ON "InventoryImportBatch"("storeId", "submissionKey");

-- CreateIndex
CREATE INDEX "InventoryImportBatch_organizationId_storeId_fingerprint_idx" ON "InventoryImportBatch"("organizationId", "storeId", "fingerprint");

-- CreateIndex
CREATE INDEX "InventoryImportBatch_storeId_status_payloadExpiresAt_idx" ON "InventoryImportBatch"("storeId", "status", "payloadExpiresAt");

-- CreateIndex
CREATE INDEX "InventoryImportBatch_organizationId_idx" ON "InventoryImportBatch"("organizationId");

-- CreateIndex
CREATE INDEX "InventoryImportBatch_createdById_idx" ON "InventoryImportBatch"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryImportRow_movementId_key" ON "InventoryImportRow"("movementId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryImportRow_batchId_rowKey_key" ON "InventoryImportRow"("batchId", "rowKey");

-- CreateIndex
CREATE INDEX "InventoryImportRow_batchId_status_idx" ON "InventoryImportRow"("batchId", "status");

-- CreateIndex
CREATE INDEX "InventoryImportRow_storeId_idx" ON "InventoryImportRow"("storeId");

-- CreateIndex
CREATE INDEX "InventoryImportRow_organizationId_idx" ON "InventoryImportRow"("organizationId");

-- AddForeignKey
ALTER TABLE "InventoryImportBatch" ADD CONSTRAINT "InventoryImportBatch_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey (composite store ownership)
ALTER TABLE "InventoryImportBatch" ADD CONSTRAINT "InventoryImportBatch_storeId_organizationId_fkey" FOREIGN KEY ("storeId", "organizationId") REFERENCES "Store"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryImportBatch" ADD CONSTRAINT "InventoryImportBatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryImportRow" ADD CONSTRAINT "InventoryImportRow_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
