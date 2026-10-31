-- POS Phase 1: durable checkout idempotency (store-scoped).
-- Counter orders and legacy POS rows keep NULL keys (PostgreSQL UNIQUE allows multiple NULLs).

ALTER TABLE "SalesOrder" ADD COLUMN "idempotencyKey" TEXT;
ALTER TABLE "SalesOrder" ADD COLUMN "idempotencyPayloadHash" TEXT;

CREATE UNIQUE INDEX "SalesOrder_storeId_idempotencyKey_key" ON "SalesOrder"("storeId", "idempotencyKey");
