-- M2 (Release 1, expand): Warehouse.organizationId, backfilled from Store.
-- Additive: nullable column + indexes. NOT NULL and the composite FK to
-- Store(id, organizationId) are the Release 2 contract (M6).

-- Pre-check: every warehouse must reference an existing store.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Warehouse" w
    LEFT JOIN "Store" s ON s."id" = w."storeId"
    WHERE s."id" IS NULL
  ) THEN
    RAISE EXCEPTION 'M2 aborted: Warehouse rows reference a missing Store';
  END IF;
END $$;

ALTER TABLE "Warehouse" ADD COLUMN "organizationId" TEXT;

UPDATE "Warehouse" w
SET "organizationId" = s."organizationId"
FROM "Store" s
WHERE s."id" = w."storeId";

-- Post-check: backfill complete.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Warehouse" WHERE "organizationId" IS NULL) THEN
    RAISE EXCEPTION 'M2 aborted: Warehouse.organizationId backfill incomplete';
  END IF;
END $$;

-- Composite FK target for (warehouseId, storeId) references from documents (M7).
CREATE UNIQUE INDEX "Warehouse_id_storeId_key" ON "Warehouse"("id", "storeId");

CREATE INDEX "Warehouse_organizationId_idx" ON "Warehouse"("organizationId");
