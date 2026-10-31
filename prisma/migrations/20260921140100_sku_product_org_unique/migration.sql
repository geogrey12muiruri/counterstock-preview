-- Prisma requires a unique on composite FK fields for 1:1 Product↔Sku.
CREATE UNIQUE INDEX IF NOT EXISTS "Sku_productId_organizationId_key"
  ON "Sku"("productId", "organizationId");
