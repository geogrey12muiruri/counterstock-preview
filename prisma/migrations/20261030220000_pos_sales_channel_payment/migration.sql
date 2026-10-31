-- CreateEnum
CREATE TYPE "SalesChannel" AS ENUM ('COUNTER_ORDER', 'POS');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'MOBILE_MONEY', 'CARD');

-- AlterTable
ALTER TABLE "SalesOrder" ADD COLUMN "channel" "SalesChannel" NOT NULL DEFAULT 'COUNTER_ORDER',
ADD COLUMN "paymentMethod" "PaymentMethod",
ADD COLUMN "amountTendered" DECIMAL(18,4),
ADD COLUMN "changeDue" DECIMAL(18,4),
ADD COLUMN "discountAmount" DECIMAL(18,4) NOT NULL DEFAULT 0,
ADD COLUMN "paymentReference" TEXT,
ADD COLUMN "receiptNumber" TEXT;

-- CreateIndex
CREATE INDEX "SalesOrder_storeId_channel_createdAt_idx" ON "SalesOrder"("storeId", "channel", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SalesOrder_storeId_receiptNumber_key" ON "SalesOrder"("storeId", "receiptNumber");
