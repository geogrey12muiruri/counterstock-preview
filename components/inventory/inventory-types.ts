import type { ProductListFilterFlags } from "@/lib/catalogue/product-list-filters";
import type {
  InventoryLocationMetrics,
  ProductInventorySummary,
} from "@/lib/inventory/product-inventory-summary";

export type InventoryRow = {
  id: string | null;
  warehouseId: string;
  warehouseName: string;
  skuId: string;
  skuCode: string;
  productId: string;
  productName: string;
  unitLabel?: string | null;
  quantityMode?: "discrete" | "measured";
  trackingPolicy: string;
  quantityOnHand: number;
  quantityAvailable: number;
  quantityReserved?: number;
  reorderPoint: number | null;
  stockStatus: "ok" | "low" | "zero";
  hasOpening: boolean;
};

export type InventoryWarehouseOption = {
  id: string;
  name: string;
  status: string;
};

export type InventoryCategoryOption = {
  id: string;
  name: string;
};

export type InventoryView = "products" | "locations";

export type InventoryTableFilters = {
  warehouseId?: string;
  q?: string;
  includeZero: boolean;
  lowStock: boolean;
} & ProductListFilterFlags;

export type InventoryProductMetrics = {
  productCount: number;
  outOfStockProducts: number;
  productsWithStock: number;
  availableUnits: number;
  reservedUnits: number;
};

export type { InventoryLocationMetrics, ProductInventorySummary };

export type InventoryStockOpMode = "opening" | "receive" | "adjust";
