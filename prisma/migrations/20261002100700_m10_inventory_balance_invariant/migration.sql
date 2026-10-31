-- M10 (Release 1): enforce 0 <= quantityReserved <= quantityOnHand on InventoryBalance.
-- Run prisma/verification/r1_preflight.sql (balance_invariant_violation) read-only first.
-- Existing violations abort the migration; they need a business decision, not auto-repair.
DO $$
DECLARE
  violations bigint;
BEGIN
  SELECT COUNT(*) INTO violations
  FROM "InventoryBalance"
  WHERE "quantityOnHand" < 0
     OR "quantityReserved" < 0
     OR "quantityReserved" > "quantityOnHand";
  IF violations > 0 THEN
    RAISE EXCEPTION 'M10 aborted: % InventoryBalance row(s) violate 0 <= reserved <= onHand', violations;
  END IF;
END $$;

ALTER TABLE "InventoryBalance" ADD CONSTRAINT "InventoryBalance_quantityOnHand_nonnegative"
  CHECK ("quantityOnHand" >= 0);
ALTER TABLE "InventoryBalance" ADD CONSTRAINT "InventoryBalance_quantityReserved_nonnegative"
  CHECK ("quantityReserved" >= 0);
ALTER TABLE "InventoryBalance" ADD CONSTRAINT "InventoryBalance_reserved_lte_onhand"
  CHECK ("quantityReserved" <= "quantityOnHand");
