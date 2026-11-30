import { describe, expect, it } from "vitest";
import {
  aggregateProductInventory,
  filterProductInventory,
  inventoryDashboardSummary,
  productInventoryMetrics,
  productStockStatusLabel,
  type LocationInventoryInput,
} from "@/lib/inventory/product-inventory-summary";

/** ACTRAPID across 5 warehouses: 4 empty, 1 with 537. */
function actrapidLocations(): LocationInventoryInput[] {
  const base = {
    productId: "prod-act",
    productName: "ACTRAPID 100IU 10ML (human)",
    skuId: "sku-act",
    skuCode: "PRD-ACTRAPID-100IU-10ML-HUMAN",
  };
  return [
    { ...base, quantityOnHand: 0, quantityReserved: 0, quantityAvailable: 0 },
    { ...base, quantityOnHand: 0, quantityReserved: 0, quantityAvailable: 0 },
    { ...base, quantityOnHand: 0, quantityReserved: 0, quantityAvailable: 0 },
    { ...base, quantityOnHand: 0, quantityReserved: 0, quantityAvailable: 0 },
    {
      ...base,
      quantityOnHand: 537,
      quantityReserved: 0,
      quantityAvailable: 537,
    },
  ];
}

describe("aggregateProductInventory", () => {
  it("aggregates ACTRAPID without calling the product Zero", () => {
    const [row] = aggregateProductInventory(actrapidLocations());
    expect(row).toMatchObject({
      totalOnHand: 537,
      totalReserved: 0,
      totalAvailable: 537,
      locationCount: 5,
      stockedLocations: 1,
      zeroStockLocations: 4,
      hasOpeningAnywhere: false,
      stockStatus: "ok",
    });
    expect(row!.stockStatus).not.toBe("zero");
  });

  it("marks product zero only when aggregate available is 0", () => {
    const rows = aggregateProductInventory([
      {
        productId: "p1",
        productName: "Empty",
        skuId: "s1",
        skuCode: "SKU-1",
        quantityOnHand: 0,
        quantityReserved: 0,
        quantityAvailable: 0,
      },
      {
        productId: "p1",
        productName: "Empty",
        skuId: "s1",
        skuCode: "SKU-1",
        quantityOnHand: 0,
        quantityReserved: 0,
        quantityAvailable: 0,
      },
    ]);
    expect(rows[0]!.stockStatus).toBe("zero");
    expect(rows[0]!.totalAvailable).toBe(0);
    expect(rows[0]!.zeroStockLocations).toBe(2);
    expect(rows[0]!.stockedLocations).toBe(0);
    expect(rows[0]!.hasOpeningAnywhere).toBe(false);
  });

  it("tracks hasOpeningAnywhere across locations", () => {
    const rows = aggregateProductInventory([
      {
        productId: "p1",
        productName: "Empty",
        skuId: "s1",
        skuCode: "SKU-1",
        quantityOnHand: 0,
        quantityReserved: 0,
        quantityAvailable: 0,
        hasOpening: false,
      },
      {
        productId: "p1",
        productName: "Empty",
        skuId: "s1",
        skuCode: "SKU-1",
        quantityOnHand: 0,
        quantityReserved: 0,
        quantityAvailable: 0,
        hasOpening: true,
      },
    ]);
    expect(rows[0]!.hasOpeningAnywhere).toBe(true);
    expect(rows[0]!.stockStatus).toBe("zero");
  });

  it("aggregates reserved and available across warehouses", () => {
    const rows = aggregateProductInventory([
      {
        productId: "p",
        productName: "X",
        skuId: "s",
        skuCode: "S",
        quantityOnHand: 10,
        quantityReserved: 2,
        quantityAvailable: 8,
      },
      {
        productId: "p",
        productName: "X",
        skuId: "s",
        skuCode: "S",
        quantityOnHand: 5,
        quantityReserved: 1,
        quantityAvailable: 4,
      },
    ]);
    expect(rows[0]).toMatchObject({
      totalOnHand: 15,
      totalReserved: 3,
      totalAvailable: 12,
      stockStatus: "ok",
      locationCount: 2,
      stockedLocations: 2,
      zeroStockLocations: 0,
    });
  });

  it("keeps separate SKUs separate", () => {
    const rows = aggregateProductInventory([
      {
        productId: "a",
        productName: "A",
        skuId: "sa",
        skuCode: "A",
        quantityOnHand: 1,
        quantityReserved: 0,
        quantityAvailable: 1,
      },
      {
        productId: "b",
        productName: "B",
        skuId: "sb",
        skuCode: "B",
        quantityOnHand: 0,
        quantityReserved: 0,
        quantityAvailable: 0,
      },
    ]);
    expect(rows).toHaveLength(2);
  });
});

describe("productStockStatusLabel", () => {
  it("distinguishes never-opened zero from restocking", () => {
    expect(
      productStockStatusLabel({ stockStatus: "ok", hasOpeningAnywhere: true }),
    ).toBe("Ready to sell");
    expect(
      productStockStatusLabel({
        stockStatus: "zero",
        hasOpeningAnywhere: false,
      }),
    ).toBe("No opening stock");
    expect(
      productStockStatusLabel({
        stockStatus: "zero",
        hasOpeningAnywhere: true,
      }),
    ).toBe("Need restocking");
  });
});

describe("filterProductInventory", () => {
  const products = aggregateProductInventory([
    ...actrapidLocations().map((row, i) => ({
      ...row,
      categoryId: "cat-a",
      hasSellPrice: true,
      hasOpening: i === 4,
      locationBelowReorder: i === 4,
    })),
    {
      productId: "empty",
      productName: "EMPTY SKU",
      skuId: "sku-empty",
      skuCode: "EMPTY",
      quantityOnHand: 0,
      quantityReserved: 0,
      quantityAvailable: 0,
      categoryId: "cat-b",
      hasSellPrice: false,
      hasOpening: false,
      locationBelowReorder: false,
    },
  ]);

  it("empty flags returns every product", () => {
    expect(
      filterProductInventory(products, {
        belowReorder: false,
        noOpening: false,
        noPrice: false,
      }),
    ).toHaveLength(2);
  });

  it("noOpening returns products without opening stock", () => {
    const filtered = filterProductInventory(products, {
      belowReorder: false,
      noOpening: true,
      noPrice: false,
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0]!.skuCode).toBe("EMPTY");
  });

  it("noPrice returns products without sell price", () => {
    const filtered = filterProductInventory(products, {
      belowReorder: false,
      noOpening: false,
      noPrice: true,
    });
    expect(filtered.map((p) => p.skuCode)).toEqual(["EMPTY"]);
  });

  it("belowReorder returns products with a low location", () => {
    const filtered = filterProductInventory(products, {
      belowReorder: true,
      noOpening: false,
      noPrice: false,
    });
    expect(filtered.map((p) => p.skuCode)).toEqual([
      "PRD-ACTRAPID-100IU-10ML-HUMAN",
    ]);
  });

  it("category ANDs with readiness flags", () => {
    const filtered = filterProductInventory(products, {
      categoryId: "cat-b",
      belowReorder: false,
      noOpening: true,
      noPrice: true,
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0]!.skuCode).toBe("EMPTY");
  });
});

describe("productInventoryMetrics", () => {
  it("counts full product set not a page slice", () => {
    const all = aggregateProductInventory(actrapidLocations());
    const metrics = productInventoryMetrics(all);
    expect(metrics.productCount).toBe(1);
    expect(metrics.outOfStockProducts).toBe(0);
    expect(metrics.productsWithStock).toBe(1);
    expect(metrics.availableUnits).toBe(537);
  });
});

describe("inventoryDashboardSummary", () => {
  it("returns business metrics and chart-ready health distribution", () => {
    const summary = inventoryDashboardSummary([
      {
        quantityOnHand: 12,
        quantityReserved: 3,
        quantityAvailable: 9,
        reorderPoint: 5,
        stockStatus: "ok",
      },
      {
        quantityOnHand: 4,
        quantityReserved: 2,
        quantityAvailable: 2,
        reorderPoint: 8,
        stockStatus: "low",
      },
      {
        quantityOnHand: 0,
        quantityReserved: 0,
        quantityAvailable: 0,
        reorderPoint: 4,
        stockStatus: "zero",
      },
    ]);

    expect(summary.metrics).toMatchObject({
      productsInView: 3,
      readyToSell: 1,
      runningLow: 1,
      outOfStock: 1,
      availableUnits: 11,
      reservedUnits: 5,
    });

    expect(summary.healthDistribution).toEqual({
      ok: 1,
      low: 1,
      zero: 1,
    });
  });
});
