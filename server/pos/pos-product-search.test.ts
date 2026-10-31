import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const {
  findManySku,
  findManyPrice,
  findManyBalance,
  findUniqueWarehouse,
  findFirstWarehouse,
  findUniqueStore,
  findUniqueBarcode,
  canInStoreMock,
} = vi.hoisted(() => ({
  findManySku: vi.fn(),
  findManyPrice: vi.fn(),
  findManyBalance: vi.fn(),
  findUniqueWarehouse: vi.fn(),
  findFirstWarehouse: vi.fn(),
  findUniqueStore: vi.fn(),
  findUniqueBarcode: vi.fn(),
  canInStoreMock: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    sku: { findMany: findManySku },
    store: { findUnique: findUniqueStore },
    productBarcode: { findUnique: findUniqueBarcode },
    storeSkuSellPrice: { findMany: findManyPrice },
    inventoryBalance: { findMany: findManyBalance },
    warehouse: {
      findUnique: findUniqueWarehouse,
      findFirst: findFirstWarehouse,
    },
  },
}));

vi.mock("@/server/tenancy/store-access", () => ({
  canInStore: canInStoreMock,
}));

import { searchPosProducts } from "@/server/pos/pos-product-search";

const actor = { id: "u1", role: "admin" as const };

function skuRow(id: string, code: string, name: string, type = "stocked") {
  return {
    id,
    code,
    product: { name, type, unitLabel: "pcs", quantityMode: "discrete" as const },
  };
}

describe("searchPosProducts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canInStoreMock.mockResolvedValue(true);
    findFirstWarehouse.mockResolvedValue({ id: "wh1" });
    findUniqueStore.mockResolvedValue({ organizationId: "org1" });
    findUniqueBarcode.mockResolvedValue(null);
    findManyPrice.mockResolvedValue([
      { skuId: "sku1", unitPrice: new Prisma.Decimal(25) },
    ]);
    findManyBalance.mockResolvedValue([
      {
        skuId: "sku1",
        quantityOnHand: new Prisma.Decimal(10),
        quantityReserved: new Prisma.Decimal(2),
      },
    ]);
  });

  it("forbids actors without pos.checkout", async () => {
    canInStoreMock.mockResolvedValue(false);
    const result = await searchPosProducts(actor, "st1", {
      q: "bolt",
      limit: 20,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("FORBIDDEN");
    expect(findManySku).not.toHaveBeenCalled();
  });

  it("matches exact SKU code first then fuzzy name/code", async () => {
    findManySku
      .mockResolvedValueOnce([skuRow("sku1", "EL-SW-1G", "1-Gang Switch")])
      .mockResolvedValueOnce([skuRow("sku2", "EL-SW-2G", "2-Gang Switch")]);

    const result = await searchPosProducts(actor, "st1", {
      q: "EL-SW-1G",
      limit: 20,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(findManySku.mock.calls[0]![0]).toEqual(
      expect.objectContaining({
        where: expect.objectContaining({
          code: { equals: "EL-SW-1G", mode: "insensitive" },
          product: expect.objectContaining({
            status: "active",
            isSellable: true,
            storeConfigs: {
              some: { storeId: "st1", enabled: true, salesEnabled: true },
            },
          }),
        }),
      }),
    );
    expect(findManySku.mock.calls[1]![0].where.OR).toEqual([
      { code: { contains: "EL-SW-1G", mode: "insensitive" } },
      { product: { name: { contains: "EL-SW-1G", mode: "insensitive" } } },
    ]);
    expect(result.items.map((i) => i.skuId)).toEqual(["sku1", "sku2"]);
  });

  it("partial name match uses contains search when no exact code hit", async () => {
    findManySku.mockResolvedValueOnce([]).mockResolvedValueOnce([
      skuRow("sku1", "HW-BOLT-M10", "Hex Bolt M10"),
    ]);

    const result = await searchPosProducts(actor, "st1", {
      q: "bolt",
      limit: 10,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items).toHaveLength(1);
    expect(result.items[0]!.name).toBe("Hex Bolt M10");
    expect(result.items[0]!.matchKind).toBe("fuzzy");
  });

  it("resolves an org barcode to a sellable SKU when code miss", async () => {
    findUniqueBarcode.mockResolvedValue({ skuId: "sku1" });
    findManySku
      .mockResolvedValueOnce([]) // exact code
      .mockResolvedValueOnce([skuRow("sku1", "EL-SW-1G", "1-Gang Switch")]) // barcode sku
      .mockResolvedValueOnce([]); // fuzzy

    const result = await searchPosProducts(actor, "st1", {
      q: "5901234123457",
      limit: 10,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      skuId: "sku1",
      matchKind: "barcode_exact",
    });
  });

  it("empty query lists sellable SKUs for the store up to limit", async () => {
    findManySku.mockResolvedValueOnce([
      skuRow("sku1", "A-1", "Alpha"),
      skuRow("sku2", "B-2", "Beta"),
    ]);
    findManyPrice.mockResolvedValue([
      { skuId: "sku1", unitPrice: new Prisma.Decimal(1) },
      { skuId: "sku2", unitPrice: new Prisma.Decimal(2) },
    ]);
    findManyBalance.mockResolvedValue([]);

    const result = await searchPosProducts(actor, "st1", { q: "", limit: 2 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(findManySku).toHaveBeenCalledTimes(1);
    expect(findManySku.mock.calls[0]![0]).toEqual(
      expect.objectContaining({
        take: 2,
        orderBy: { code: "asc" },
      }),
    );
    expect(result.items).toHaveLength(2);
  });

  it("returns store sell price and available qty at warehouse", async () => {
    // exact then fuzzy (remaining limit)
    findManySku
      .mockResolvedValueOnce([skuRow("sku1", "EL-SW-1G", "1-Gang Switch")])
      .mockResolvedValueOnce([]);

    const result = await searchPosProducts(actor, "st1", {
      q: "EL-SW",
      limit: 20,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items[0]).toMatchObject({
      skuId: "sku1",
      unitPrice: 25,
      available: 8,
      stocked: true,
      warehouseId: "wh1",
    });
    expect(findManyPrice).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { storeId: "st1", skuId: { in: ["sku1"] } },
      }),
    );
  });

  it("scopes to an explicit warehouse in the store", async () => {
    findUniqueWarehouse.mockResolvedValue({
      id: "wh2",
      storeId: "st1",
      status: "active",
    });
    findManySku.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    const result = await searchPosProducts(actor, "st1", {
      q: "x",
      warehouseId: "wh2",
      limit: 20,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warehouseId).toBe("wh2");
    expect(findFirstWarehouse).not.toHaveBeenCalled();
  });

  it("rejects warehouse from another store", async () => {
    findUniqueWarehouse.mockResolvedValue({
      id: "wh-x",
      storeId: "other",
      status: "active",
    });
    const result = await searchPosProducts(actor, "st1", {
      q: "x",
      warehouseId: "wh-x",
      limit: 20,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("WAREHOUSE_NOT_FOUND");
  });

  it("returns null unitPrice when store price is missing", async () => {
    findManySku
      .mockResolvedValueOnce([skuRow("sku1", "NO-PRICE", "Unpriced")])
      .mockResolvedValueOnce([]);
    findManyPrice.mockResolvedValue([]);
    findManyBalance.mockResolvedValue([]);

    const result = await searchPosProducts(actor, "st1", {
      q: "NO-PRICE",
      limit: 5,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items[0]!.unitPrice).toBeNull();
  });

  it("non-stocked products omit available quantity", async () => {
    findManySku
      .mockResolvedValueOnce([
        skuRow("sku1", "SVC-1", "Install", "non_stocked"),
      ])
      .mockResolvedValueOnce([]);
    findManyPrice.mockResolvedValue([
      { skuId: "sku1", unitPrice: new Prisma.Decimal(100) },
    ]);

    const result = await searchPosProducts(actor, "st1", {
      q: "SVC",
      limit: 5,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items[0]).toMatchObject({
      stocked: false,
      available: null,
      unitPrice: 100,
    });
  });
});
