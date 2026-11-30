import type {
  InventoryRow,
  InventoryStockOpMode,
  InventoryWarehouseOption,
  ProductInventorySummary,
} from "@/components/inventory/inventory-types";

export function activeWarehouses(
  warehouses: InventoryWarehouseOption[],
): InventoryWarehouseOption[] {
  return warehouses.filter((w) => w.status === "active");
}

export function productStockOpMode(
  product: ProductInventorySummary,
): InventoryStockOpMode {
  return product.hasOpeningAnywhere ? "receive" : "opening";
}

export function productStockOpLabel(mode: InventoryStockOpMode): string {
  return mode === "opening" ? "Set opening" : "Receive";
}

/**
 * Build a panel target from a product summary + warehouse.
 * Per-warehouse quantities are unknown on the By product view; APIs enforce
 * opening-before-receive.
 */
export function inventoryRowFromProduct(
  product: ProductInventorySummary,
  warehouse: InventoryWarehouseOption,
  mode: InventoryStockOpMode,
): InventoryRow {
  return {
    id: null,
    warehouseId: warehouse.id,
    warehouseName: warehouse.name,
    skuId: product.skuId,
    skuCode: product.skuCode,
    productId: product.productId,
    productName: product.productName,
    trackingPolicy: "none",
    quantityOnHand: 0,
    quantityAvailable: 0,
    quantityReserved: 0,
    reorderPoint: null,
    stockStatus: "zero",
    hasOpening: mode !== "opening",
  };
}

export function defaultWarehouseForProductOp(
  warehouses: InventoryWarehouseOption[],
): InventoryWarehouseOption | null {
  const active = activeWarehouses(warehouses);
  if (active.length === 0) return null;
  const main = active.find(
    (w) => w.name.toLowerCase() === "main" || w.name.toLowerCase().includes("main"),
  );
  return main ?? active[0]!;
}
