/**
 * Product-level inventory aggregation (Wave 0 semantics).
 * Pure functions — no DB. Aggregate location rows → product rows.
 *
 * Product status uses aggregate available only:
 * - available <= 0 → zero (out of stock)
 * - available > 0 → ok (never "zero" due to empty warehouses)
 *
 * Reorder "low" stays location-scoped; product.belowReorder is true when any
 * location is low (for list filtering only).
 */

import {
  matchesProductListFilters,
  type ProductListFilterFlags,
} from "@/lib/catalogue/product-list-filters";

export type LocationInventoryInput = {
  productId: string;
  productName: string;
  skuId: string;
  skuCode: string;
  quantityOnHand: number;
  quantityReserved: number;
  quantityAvailable: number;
  /** True when OPENING_STOCK exists for this warehouse × SKU. */
  hasOpening?: boolean;
  categoryId?: string | null;
  categoryName?: string | null;
  hasSellPrice?: boolean;
  /** Location at/below reorder point. */
  locationBelowReorder?: boolean;
};

export type ProductInventorySummary = {
  productKey: string;
  productId: string;
  productName: string;
  skuId: string;
  skuCode: string;
  totalOnHand: number;
  totalReserved: number;
  totalAvailable: number;
  locationCount: number;
  stockedLocations: number;
  zeroStockLocations: number;
  /** True if any warehouse location has opening stock set. */
  hasOpeningAnywhere: boolean;
  /** Aggregate availability only — not location health. */
  stockStatus: "ok" | "zero";
  categoryId: string | null;
  categoryName: string | null;
  hasSellPrice: boolean;
  /** True if any location is at/below reorder point. */
  belowReorder: boolean;
};

/** Operator-facing label for product stock status. */
export function productStockStatusLabel(
  row: Pick<ProductInventorySummary, "stockStatus" | "hasOpeningAnywhere">,
): string {
  if (row.stockStatus === "ok") return "Ready to sell";
  if (!row.hasOpeningAnywhere) return "No opening stock";
  return "Need restocking";
}

/** @deprecated Prefer ProductListFilterFlags — kept for transitional call sites. */
export type ProductInventoryFilter =
  | "all"
  | "outOfStock"
  | "hasZeroLocations";

export type InventoryHealthStatus = "ok" | "low" | "zero";

export type InventoryDashboardMetricSet = {
  productsInView: number;
  readyToSell: number;
  runningLow: number;
  outOfStock: number;
  availableUnits: number;
  reservedUnits: number;
};

export type InventoryDashboardSummary = {
  metrics: InventoryDashboardMetricSet;
  healthDistribution: Record<InventoryHealthStatus, number>;
};

export function inventoryDashboardSummary(
  rows: Array<{
    quantityOnHand: number;
    quantityReserved: number;
    quantityAvailable: number;
    reorderPoint?: number | null;
    stockStatus?: InventoryHealthStatus;
  }>,
): InventoryDashboardSummary {
  const metrics: InventoryDashboardMetricSet = {
    productsInView: rows.length,
    readyToSell: 0,
    runningLow: 0,
    outOfStock: 0,
    availableUnits: 0,
    reservedUnits: 0,
  };

  const healthDistribution: Record<InventoryHealthStatus, number> = {
    ok: 0,
    low: 0,
    zero: 0,
  };

  for (const row of rows) {
    const status: InventoryHealthStatus =
      row.stockStatus ??
      (row.quantityAvailable <= 0
        ? "zero"
        : row.reorderPoint != null && row.quantityOnHand <= row.reorderPoint
          ? "low"
          : "ok");

    if (status === "ok") metrics.readyToSell += 1;
    if (status === "low") metrics.runningLow += 1;
    if (status === "zero") metrics.outOfStock += 1;

    healthDistribution[status] += 1;
    metrics.availableUnits += row.quantityAvailable;
    metrics.reservedUnits += row.quantityReserved;
  }

  return {
    metrics,
    healthDistribution,
  };
}

export function aggregateProductInventory(
  locations: LocationInventoryInput[],
): ProductInventorySummary[] {
  const grouped = new Map<string, ProductInventorySummary>();

  for (const row of locations) {
    const key = row.skuId || row.productId;
    const existing = grouped.get(key);
    const isZeroLocation = row.quantityOnHand <= 0;
    const categoryId = row.categoryId ?? null;
    const categoryName = row.categoryName ?? null;
    const hasSellPrice = row.hasSellPrice === true;
    const locationBelowReorder = row.locationBelowReorder === true;

    if (existing) {
      existing.totalOnHand += row.quantityOnHand;
      existing.totalReserved += row.quantityReserved;
      existing.totalAvailable += row.quantityAvailable;
      existing.locationCount += 1;
      if (isZeroLocation) existing.zeroStockLocations += 1;
      else existing.stockedLocations += 1;
      if (row.hasOpening) existing.hasOpeningAnywhere = true;
      if (locationBelowReorder) existing.belowReorder = true;
      if (hasSellPrice) existing.hasSellPrice = true;
      if (existing.categoryId == null && categoryId != null) {
        existing.categoryId = categoryId;
        existing.categoryName = categoryName;
      }
      existing.stockStatus =
        existing.totalAvailable <= 0 ? "zero" : "ok";
      continue;
    }

    grouped.set(key, {
      productKey: key,
      productId: row.productId,
      productName: row.productName,
      skuId: row.skuId,
      skuCode: row.skuCode,
      totalOnHand: row.quantityOnHand,
      totalReserved: row.quantityReserved,
      totalAvailable: row.quantityAvailable,
      locationCount: 1,
      stockedLocations: isZeroLocation ? 0 : 1,
      zeroStockLocations: isZeroLocation ? 1 : 0,
      hasOpeningAnywhere: row.hasOpening === true,
      stockStatus: row.quantityAvailable <= 0 ? "zero" : "ok",
      categoryId,
      categoryName,
      hasSellPrice,
      belowReorder: locationBelowReorder,
    });
  }

  return [...grouped.values()].sort((a, b) => {
    // Out-of-stock products first for scanability, then name.
    const rank = (s: "ok" | "zero") => (s === "zero" ? 0 : 1);
    const statusDiff = rank(a.stockStatus) - rank(b.stockStatus);
    if (statusDiff !== 0) return statusDiff;
    return a.productName.localeCompare(b.productName);
  });
}

export function filterProductInventory(
  products: ProductInventorySummary[],
  filters: ProductListFilterFlags,
): ProductInventorySummary[] {
  if (
    !filters.categoryId &&
    !filters.belowReorder &&
    !filters.noOpening &&
    !filters.noPrice
  ) {
    return products;
  }
  return products.filter((p) => matchesProductListFilters(p, filters));
}

export function productInventoryMetrics(products: ProductInventorySummary[]) {
  return {
    productCount: products.length,
    outOfStockProducts: products.filter((p) => p.totalAvailable <= 0).length,
    productsWithStock: products.filter((p) => p.totalAvailable > 0).length,
    availableUnits: products.reduce((s, p) => s + p.totalAvailable, 0),
    reservedUnits: products.reduce((s, p) => s + p.totalReserved, 0),
  };
}

/** Full-scope location metrics (before pagination). */
export type InventoryLocationMetrics = {
  locationCount: number;
  zeroStockLocations: number;
  lowStockLocations: number;
  availableUnits: number;
  reservedUnits: number;
};

export type ProductInventoryMetrics = ReturnType<typeof productInventoryMetrics>;
