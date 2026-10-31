-- M1 (Release 1): composite FK targets for organization integrity.
-- Additive only. Ids are already unique, so (id, organizationId) cannot collide.

CREATE UNIQUE INDEX "Store_id_organizationId_key" ON "Store"("id", "organizationId");

CREATE UNIQUE INDEX "Sku_id_organizationId_key" ON "Sku"("id", "organizationId");
