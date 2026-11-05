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
    ...actrapidLocations(),
    {
      productId: "empty",
      productName: "EMPTY SKU",
      skuId: "sku-empty",
      skuCode: "EMPTY",
      quantityOnHand: 0,
      quantityReserved: 0,
      quantityAvailable: 0,
    },
  ]);

  it("all returns every product", () => {
    expect(filterProductInventory(products, "all")).toHaveLength(2);
  });

  it("outOfStock returns only aggregate-zero products", () => {
    const filtered = filterProductInventory(products, "outOfStock");
    expect(filtered).toHaveLength(1);
    expect(filtered[0]!.skuCode).toBe("EMPTY");
  });

  it("hasZeroLocations includes stocked products with empty warehouses", () => {
    const filtered = filterProductInventory(products, "hasZeroLocations");
    expect(filtered.map((p) => p.skuCode).sort()).toEqual([
      "EMPTY",
      "PRD-ACTRAPID-100IU-10ML-HUMAN",
    ]);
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
