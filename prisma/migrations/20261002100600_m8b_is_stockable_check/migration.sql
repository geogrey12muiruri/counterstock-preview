-- M8b (Release 1): lock isStockable to type until the column is dropped (M15).
ALTER TABLE "Product" ADD CONSTRAINT "Product_isStockable_matches_type"
  CHECK ("isStockable" = (type = 'stocked'));
