-- Release 1 preflight (M1–M5, M8a/M8b). READ-ONLY. Run before `prisma migrate deploy`.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -At -F ' | ' \
--     -c 'SET default_transaction_read_only = on;' -f prisma/verification/r1_preflight.sql
-- Every count must be 0 for the migration it gates. Any non-zero count: STOP and report;
-- the migrations abort on these rows and never rewrite them.
-- product_tracking_not_none and balance_invariant_violation gate Release 2 (M9b, M10), not R1.
SELECT 'warehouse_null_store (M2)' k, count(*) FROM "Warehouse" w LEFT JOIN "Store" s ON s.id=w."storeId" WHERE s.id IS NULL
UNION ALL SELECT 'psc_org_mismatch (M3)', count(*) FROM "ProductStoreConfiguration" c JOIN "Product" p ON p.id=c."productId" JOIN "Store" s ON s.id=c."storeId" WHERE p."organizationId"<>s."organizationId"
UNION ALL SELECT 'price_org_mismatch (M4)', count(*) FROM "StoreSkuSellPrice" x JOIN "Sku" k ON k.id=x."skuId" JOIN "Store" s ON s.id=x."storeId" WHERE k."organizationId"<>s."organizationId"
UNION ALL SELECT 'price_nonpositive (M4)', count(*) FROM "StoreSkuSellPrice" WHERE "unitPrice"<=0
UNION ALL SELECT 'balance_org_mismatch (M5)', count(*) FROM "InventoryBalance" b JOIN "Warehouse" w ON w.id=b."warehouseId" JOIN "Store" s ON s.id=w."storeId" JOIN "Sku" k ON k.id=b."skuId" WHERE k."organizationId"<>s."organizationId"
UNION ALL SELECT 'movement_org_mismatch (M5)', count(*) FROM "StockMovement" m JOIN "Warehouse" w ON w.id=m."warehouseId" JOIN "Store" s ON s.id=w."storeId" JOIN "Sku" k ON k.id=m."skuId" WHERE k."organizationId"<>s."organizationId"
UNION ALL SELECT 'so_wh_store_mismatch (M7)', count(*) FROM "SalesOrder" o JOIN "Warehouse" w ON w.id=o."warehouseId" WHERE w."storeId"<>o."storeId"
UNION ALL SELECT 'sol_org_mismatch (M5)', count(*) FROM "SalesOrderLine" l JOIN "SalesOrder" o ON o.id=l."orderId" JOIN "Store" s ON s.id=o."storeId" JOIN "Sku" k ON k.id=l."skuId" WHERE k."organizationId"<>s."organizationId"
UNION ALL SELECT 'po_wh_store_mismatch (M7)', count(*) FROM "PurchaseOrder" o JOIN "Warehouse" w ON w.id=o."warehouseId" WHERE w."storeId"<>o."storeId"
UNION ALL SELECT 'pol_org_mismatch (M5)', count(*) FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o.id=l."purchaseOrderId" JOIN "Store" s ON s.id=o."storeId" JOIN "Sku" k ON k.id=l."skuId" WHERE k."organizationId"<>s."organizationId"
UNION ALL SELECT 'transfer_cross_store (M5)', count(*) FROM "StockTransfer" t JOIN "Warehouse" a ON a.id=t."fromWarehouseId" JOIN "Warehouse" b ON b.id=t."toWarehouseId" WHERE a."storeId"<>b."storeId"
UNION ALL SELECT 'stl_org_mismatch (M5)', count(*) FROM "StockTransferLine" l JOIN "StockTransfer" t ON t.id=l."transferId" JOIN "Warehouse" w ON w.id=t."fromWarehouseId" JOIN "Store" s ON s.id=w."storeId" JOIN "Sku" k ON k.id=l."skuId" WHERE k."organizationId"<>s."organizationId"
UNION ALL SELECT 'product_isstockable_mismatch (M8a/M8b)', count(*) FROM "Product" WHERE "isStockable" <> ("type"='stocked')
UNION ALL SELECT 'product_tracking_not_none (R2 M9b)', count(*) FROM "Product" WHERE "trackingPolicy"<>'none'
UNION ALL SELECT 'balance_invariant_violation (R2 M10)', count(*) FROM "InventoryBalance" WHERE "quantityOnHand"<0 OR "quantityReserved"<0 OR "quantityReserved">"quantityOnHand";
