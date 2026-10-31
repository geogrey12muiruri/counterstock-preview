-- M8a (Release 1): verify Product.isStockable = (type = 'stocked').
-- Deliberately does NOT rewrite isStockable: flipping it would change gate
-- outcomes for the affected products, which needs a business decision.
-- Read-only report for operators:
--   SELECT id, "organizationId", type, "isStockable" FROM "Product"
--   WHERE "isStockable" <> (type = 'stocked');
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Product" WHERE "isStockable" <> (type = 'stocked')) THEN
    RAISE EXCEPTION 'M8a aborted: Product rows where isStockable contradicts type require a business decision';
  END IF;
END $$;
