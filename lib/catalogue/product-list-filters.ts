/**
 * Shared product readiness filters for Inventory (By product) and Products.
 * Filters AND together. Lifecycle / search stay page-local.
 */

export const PRODUCT_LIST_FILTER_PARAMS = {
  categoryId: "categoryId",
  belowReorder: "belowReorder",
  noOpening: "noOpening",
  noPrice: "noPrice",
} as const;

export type ProductListFilterFlags = {
  categoryId?: string;
  belowReorder: boolean;
  noOpening: boolean;
  noPrice: boolean;
};

export type ProductListFilterRow = {
  categoryId: string | null;
  hasOpeningAnywhere: boolean;
  hasSellPrice: boolean;
  /** True when any warehouse location is at/below reorder point. */
  belowReorder: boolean;
};

export const PRODUCT_LIST_FILTER_LABELS = {
  category: "Category",
  categoryAll: "All categories",
  belowReorder: "Below reorder",
  noOpening: "No opening stock",
  noPrice: "No sell price",
} as const;

export function emptyProductListFilters(): ProductListFilterFlags {
  return {
    belowReorder: false,
    noOpening: false,
    noPrice: false,
  };
}

export function matchesProductListFilters(
  row: ProductListFilterRow,
  filters: ProductListFilterFlags,
): boolean {
  if (filters.categoryId && row.categoryId !== filters.categoryId) {
    return false;
  }
  if (filters.belowReorder && !row.belowReorder) return false;
  if (filters.noOpening && row.hasOpeningAnywhere) return false;
  if (filters.noPrice && row.hasSellPrice) return false;
  return true;
}

export function productListFiltersActive(
  filters: ProductListFilterFlags,
): boolean {
  return Boolean(
    filters.categoryId ||
      filters.belowReorder ||
      filters.noOpening ||
      filters.noPrice,
  );
}

/** Parse 0/1/true/false query flags used on inventory URLs. */
export function parseQueryFlag(
  value: string | undefined,
): boolean | undefined {
  if (value === undefined) return undefined;
  if (value === "1" || value === "true") return true;
  if (value === "0" || value === "false") return false;
  return undefined;
}
