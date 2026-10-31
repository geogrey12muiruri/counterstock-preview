-- Slice 4: Organization-scoped catalogue (Category, Product, Sku).
-- Deterministic backfill to Legacy org (all stores already belong there).

-- 1. Add nullable organizationId
ALTER TABLE "Category" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "Product" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "Sku" ADD COLUMN "organizationId" TEXT;

-- 2. Backfill from Legacy organization (sole tenant for existing data)
UPDATE "Category" SET "organizationId" = 'org_legacy_bkg_demo' WHERE "organizationId" IS NULL;
UPDATE "Product" SET "organizationId" = 'org_legacy_bkg_demo' WHERE "organizationId" IS NULL;
UPDATE "Sku" SET "organizationId" = 'org_legacy_bkg_demo' WHERE "organizationId" IS NULL;

-- 3. Fail closed if any catalogue row remains unassigned
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Category" WHERE "organizationId" IS NULL)
     OR EXISTS (SELECT 1 FROM "Product" WHERE "organizationId" IS NULL)
     OR EXISTS (SELECT 1 FROM "Sku" WHERE "organizationId" IS NULL) THEN
    RAISE EXCEPTION 'Catalogue organizationId backfill incomplete';
  END IF;
END $$;

-- 4. Sku must match its Product organization (pre-constraint sanity)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Sku" s
    INNER JOIN "Product" p ON p."id" = s."productId"
    WHERE s."organizationId" IS DISTINCT FROM p."organizationId"
  ) THEN
    RAISE EXCEPTION 'Sku.organizationId does not match Product.organizationId';
  END IF;
END $$;

-- Product category must be same org when set
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Product" p
    INNER JOIN "Category" c ON c."id" = p."categoryId"
    WHERE p."organizationId" IS DISTINCT FROM c."organizationId"
  ) THEN
    RAISE EXCEPTION 'Product.categoryId crosses organization boundary';
  END IF;
END $$;

-- Category parent must be same org when set
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Category" c
    INNER JOIN "Category" p ON p."id" = c."parentId"
    WHERE c."organizationId" IS DISTINCT FROM p."organizationId"
  ) THEN
    RAISE EXCEPTION 'Category.parentId crosses organization boundary';
  END IF;
END $$;

-- 5. Require NOT NULL
ALTER TABLE "Category" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "Product" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "Sku" ALTER COLUMN "organizationId" SET NOT NULL;

-- 6. Drop global Sku code uniqueness; add org-scoped
DROP INDEX IF EXISTS "Sku_code_key";

-- 7. Composite unique targets for same-org FKs
CREATE UNIQUE INDEX "Category_id_organizationId_key" ON "Category"("id", "organizationId");
CREATE UNIQUE INDEX "Product_id_organizationId_key" ON "Product"("id", "organizationId");
CREATE UNIQUE INDEX "Sku_organizationId_code_key" ON "Sku"("organizationId", "code");

CREATE INDEX "Category_organizationId_idx" ON "Category"("organizationId");
CREATE INDEX "Category_organizationId_parentId_idx" ON "Category"("organizationId", "parentId");
CREATE INDEX "Product_organizationId_idx" ON "Product"("organizationId");
CREATE INDEX "Product_organizationId_name_idx" ON "Product"("organizationId", "name");
CREATE INDEX "Sku_organizationId_idx" ON "Sku"("organizationId");

-- 8. Drop old Category parent FK (single-column) and Product.category FK, Sku.product FK
ALTER TABLE "Category" DROP CONSTRAINT IF EXISTS "Category_parentId_fkey";
ALTER TABLE "Product" DROP CONSTRAINT IF EXISTS "Product_categoryId_fkey";
ALTER TABLE "Sku" DROP CONSTRAINT IF EXISTS "Sku_productId_fkey";

-- 9. Organization FKs
ALTER TABLE "Category"
  ADD CONSTRAINT "Category_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Product"
  ADD CONSTRAINT "Product_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Sku"
  ADD CONSTRAINT "Sku_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- 10. Same-org composite FKs
ALTER TABLE "Category"
  ADD CONSTRAINT "Category_parentId_organizationId_fkey"
  FOREIGN KEY ("parentId", "organizationId") REFERENCES "Category"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Product"
  ADD CONSTRAINT "Product_categoryId_organizationId_fkey"
  FOREIGN KEY ("categoryId", "organizationId") REFERENCES "Category"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Sku"
  ADD CONSTRAINT "Sku_productId_organizationId_fkey"
  FOREIGN KEY ("productId", "organizationId") REFERENCES "Product"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;
