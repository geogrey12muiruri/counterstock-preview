import { describe, expect, it } from "vitest";
import {
  emptyProductListFilters,
  matchesProductListFilters,
  productListFiltersActive,
  type ProductListFilterRow,
} from "@/lib/catalogue/product-list-filters";

const base: ProductListFilterRow = {
  categoryId: "cat-tools",
  hasOpeningAnywhere: true,
  hasSellPrice: true,
  belowReorder: false,
};

describe("matchesProductListFilters", () => {
  it("matches everything when no filters are set", () => {
    expect(matchesProductListFilters(base, emptyProductListFilters())).toBe(
      true,
    );
  });

  it("ANDs category with readiness flags", () => {
    const filters = {
      categoryId: "cat-tools",
      belowReorder: true,
      noOpening: false,
      noPrice: false,
    };
    expect(
      matchesProductListFilters({ ...base, belowReorder: true }, filters),
    ).toBe(true);
    expect(
      matchesProductListFilters({ ...base, belowReorder: false }, filters),
    ).toBe(false);
    expect(
      matchesProductListFilters(
        { ...base, categoryId: "other", belowReorder: true },
        filters,
      ),
    ).toBe(false);
  });

  it("noOpening requires absence of opening stock", () => {
    const filters = {
      belowReorder: false,
      noOpening: true,
      noPrice: false,
    };
    expect(
      matchesProductListFilters({ ...base, hasOpeningAnywhere: false }, filters),
    ).toBe(true);
    expect(
      matchesProductListFilters({ ...base, hasOpeningAnywhere: true }, filters),
    ).toBe(false);
  });

  it("noPrice requires missing sell price", () => {
    const filters = {
      belowReorder: false,
      noOpening: false,
      noPrice: true,
    };
    expect(
      matchesProductListFilters({ ...base, hasSellPrice: false }, filters),
    ).toBe(true);
    expect(
      matchesProductListFilters({ ...base, hasSellPrice: true }, filters),
    ).toBe(false);
  });
});

describe("productListFiltersActive", () => {
  it("is false for empty filters", () => {
    expect(productListFiltersActive(emptyProductListFilters())).toBe(false);
  });

  it("is true when any flag or category is set", () => {
    expect(
      productListFiltersActive({
        ...emptyProductListFilters(),
        categoryId: "c1",
      }),
    ).toBe(true);
    expect(
      productListFiltersActive({
        ...emptyProductListFilters(),
        noPrice: true,
      }),
    ).toBe(true);
  });
});
