import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  warehouseFindFirst,
  configCount,
  movementFindFirst,
  importRowFindMany,
  skuFindMany,
} = vi.hoisted(() => ({
  warehouseFindFirst: vi.fn(),
  configCount: vi.fn(),
  movementFindFirst: vi.fn(),
  importRowFindMany: vi.fn(),
  skuFindMany: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    warehouse: { findFirst: warehouseFindFirst },
    productStoreConfiguration: { count: configCount },
    stockMovement: { findFirst: movementFindFirst },
    inventoryImportRow: { findMany: importRowFindMany },
    sku: { findMany: skuFindMany },
  },
}));

import {
  assessInventoryReadiness,
  INVENTORY_IMPORT_REFERENCE_TYPE,
} from "@/server/onboarding/inventory-readiness";

const STORE = "st1";
const MAIN = "wh-main";

function basePrereqs(opts?: {
  main?: { id: string } | null;
  enabled?: number;
}) {
  warehouseFindFirst.mockResolvedValue(
    opts?.main === undefined ? { id: MAIN } : opts.main,
  );
  configCount.mockResolvedValue(opts?.enabled ?? 1);
}

beforeEach(() => {
  vi.clearAllMocks();
  importRowFindMany.mockResolvedValue([]);
  skuFindMany.mockResolvedValue([]);
  movementFindFirst.mockResolvedValue(null);
});

describe("assessInventoryReadiness — prerequisites", () => {
  it("4. no active Main warehouse → not ready", async () => {
    basePrereqs({ main: null, enabled: 1 });
    const r = await assessInventoryReadiness(STORE);
    expect(r.ready).toBe(false);
    expect(r.hasActiveMainWarehouse).toBe(false);
    expect(r.hasQualifyingOpeningStock).toBe(false);
    expect(movementFindFirst).not.toHaveBeenCalled();
  });

  it("queries only active Main warehouses", async () => {
    basePrereqs({ main: null });
    await assessInventoryReadiness(STORE);
    expect(warehouseFindFirst).toHaveBeenCalledWith({
      where: { storeId: STORE, type: "main", status: "active" },
      select: { id: true },
      orderBy: { createdAt: "asc" },
    });
  });

  it("no enabled active product → not ready", async () => {
    basePrereqs({ enabled: 0 });
    const r = await assessInventoryReadiness(STORE);
    expect(r.ready).toBe(false);
    expect(r.hasEnabledActiveProduct).toBe(false);
  });

  it("5. Main exists but no qualifying opening → not ready", async () => {
    basePrereqs();
    // direct + import-stamped gate both empty
    movementFindFirst.mockResolvedValue(null);
    const r = await assessInventoryReadiness(STORE);
    expect(r.ready).toBe(false);
    expect(r.hasActiveMainWarehouse).toBe(true);
    expect(r.hasEnabledActiveProduct).toBe(true);
    expect(r.satisfiedBy).toBeNull();
    expect(importRowFindMany).not.toHaveBeenCalled();
  });
});

describe("assessInventoryReadiness — direct opening", () => {
  it("1. active Main + enabled product + direct opening → ready", async () => {
    basePrereqs();
    movementFindFirst.mockResolvedValueOnce({ id: "mov-direct" });
    const r = await assessInventoryReadiness(STORE);
    expect(r).toMatchObject({
      ready: true,
      hasQualifyingOpeningStock: true,
      satisfiedBy: "direct_opening",
    });
    expect(importRowFindMany).not.toHaveBeenCalled();
  });

  it("excludes inventory_import-stamped movements from the direct path", async () => {
    basePrereqs();
    movementFindFirst.mockResolvedValue(null);
    await assessInventoryReadiness(STORE);
    expect(movementFindFirst).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({
          movementType: "OPENING_STOCK",
          warehouseId: MAIN,
          OR: [
            { referenceType: null },
            { referenceType: { not: INVENTORY_IMPORT_REFERENCE_TYPE } },
          ],
        }),
      }),
    );
  });
});

describe("assessInventoryReadiness — completed import", () => {
  it("10. COMPLETED batch + posted opening on Main → ready", async () => {
    basePrereqs();
    movementFindFirst
      .mockResolvedValueOnce(null) // direct
      .mockResolvedValueOnce({ id: "mov-imp-gate" }) // import-stamped gate
      .mockResolvedValueOnce({ id: "mov-imp" }); // row↔movement verify
    importRowFindMany.mockResolvedValue([
      {
        batchId: "batch-1",
        skuId: "sku-1",
        movementId: "mov-imp",
        warehouseId: MAIN,
      },
    ]);
    skuFindMany.mockResolvedValue([{ id: "sku-1" }]);

    const r = await assessInventoryReadiness(STORE);
    expect(r).toMatchObject({
      ready: true,
      satisfiedBy: "completed_import",
    });
    expect(importRowFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          mode: "opening",
          status: "POSTED",
          warehouseId: MAIN,
          batch: { storeId: STORE, status: "COMPLETED" },
        }),
      }),
    );
  });

  it("11/12/13. import-stamped opening without COMPLETED batch rows → not ready", async () => {
    basePrereqs();
    movementFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "mov-partial" });
    importRowFindMany.mockResolvedValue([]);
    const r = await assessInventoryReadiness(STORE);
    expect(r.ready).toBe(false);
    expect(importRowFindMany.mock.calls[0]![0].where.batch).toEqual({
      storeId: STORE,
      status: "COMPLETED",
    });
  });

  it("16. COMPLETED row without verifying movement relationship → not ready", async () => {
    basePrereqs();
    movementFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "gate" })
      .mockResolvedValueOnce(null);
    importRowFindMany.mockResolvedValue([
      {
        batchId: "batch-1",
        skuId: "sku-1",
        movementId: "mov-missing-link",
        warehouseId: MAIN,
      },
    ]);
    skuFindMany.mockResolvedValue([{ id: "sku-1" }]);
    const r = await assessInventoryReadiness(STORE);
    expect(r.ready).toBe(false);
    expect(r.satisfiedBy).toBeNull();
  });

  it("ineligible SKU on COMPLETED import → not ready", async () => {
    basePrereqs();
    movementFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "gate" });
    importRowFindMany.mockResolvedValue([
      {
        batchId: "batch-1",
        skuId: "sku-disabled",
        movementId: "mov-imp",
        warehouseId: MAIN,
      },
    ]);
    skuFindMany.mockResolvedValue([]);
    const r = await assessInventoryReadiness(STORE);
    expect(r.ready).toBe(false);
  });
});

describe("assessInventoryReadiness — mixed workflows", () => {
  it("17. incomplete import ignored; direct opening still ready", async () => {
    basePrereqs();
    movementFindFirst.mockResolvedValueOnce({ id: "mov-direct" });
    const r = await assessInventoryReadiness(STORE);
    expect(r.satisfiedBy).toBe("direct_opening");
    expect(r.ready).toBe(true);
    expect(importRowFindMany).not.toHaveBeenCalled();
  });
});
