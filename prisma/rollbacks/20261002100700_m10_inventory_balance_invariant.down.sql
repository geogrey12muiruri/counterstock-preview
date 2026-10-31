-- Manual rollback for M10. Not applied by `prisma migrate`.
-- After running, delete the M10 row from "_prisma_migrations".
ALTER TABLE "InventoryBalance" DROP CONSTRAINT "InventoryBalance_reserved_lte_onhand";
ALTER TABLE "InventoryBalance" DROP CONSTRAINT "InventoryBalance_quantityReserved_nonnegative";
ALTER TABLE "InventoryBalance" DROP CONSTRAINT "InventoryBalance_quantityOnHand_nonnegative";
