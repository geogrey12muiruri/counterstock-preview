import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const {
  findUniquePrice,
  upsertPrice,
  deletePrice,
  findUniqueStore,
  findFirstSku,
  canInStoreMock,
} = vi.hoisted(() => ({
  findUniquePrice: vi.fn(),
  upsertPrice: vi.fn(),
  deletePrice: vi.fn(),
  findUniqueStore: vi.fn(),
  findFirstSku: vi.fn(),
  canInStoreMock: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    storeSkuSellPrice: {
      findUnique: findUniquePrice,
      upsert: upsertPrice,
      delete: deletePrice,
    },
    store: { findUnique: findUniqueStore },
    sku: { findFirst: findFirstSku },
  },
}));

vi.mock("@/server/tenancy/store-access", () => ({
  canInStore: canInStoreMock,
}));

import {
  clearStoreSkuPrice,
  getCurrentStoreSkuPrice,
  resolveSellingPrice,
  setStoreSkuPrice,
} from "@/server/pricing/pricing-service";

const operator = { id: "op1", role: "user" };
const outsider = { id: "x1", role: "user" };

function priceRow(overrides?: Partial<{
  id: string;
  storeId: string;
  skuId: string;
  unitPrice: Prisma.Decimal;
  createdAt: Date;
  updatedAt: Date;
}>) {
  return {
    id: "price1",
    storeId: "st1",
    skuId: "sku1",
    unitPrice: new Prisma.Decimal("1500"),
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    ...overrides,
  };
}

describe("getCurrentStoreSkuPrice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns mapped price when configured", async () => {
    findUniquePrice.mockResolvedValue(priceRow());
    const row = await getCurrentStoreSkuPrice("st1", "sku1");
    expect(row).toEqual({
      id: "price1",
      storeId: "st1",
      skuId: "sku1",
      unitPrice: 1500,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    });
    expect(findUniquePrice).toHaveBeenCalledWith({
      where: { storeId_skuId: { storeId: "st1", skuId: "sku1" } },
    });
  });

  it("returns null when missing — does not throw", async () => {
    findUniquePrice.mockResolvedValue(null);
    await expect(getCurrentStoreSkuPrice("st1", "sku1")).resolves.toBeNull();
  });
});

describe("resolveSellingPrice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findUniqueStore.mockResolvedValue({ id: "st1", organizationId: "org1" });
    findFirstSku.mockResolvedValue({ id: "sku1" });
  });

  it("denies without pricing.read in store", async () => {
    canInStoreMock.mockResolvedValue(false);
    const result = await resolveSellingPrice(outsider, "st1", "sku1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
    expect(findUniquePrice).not.toHaveBeenCalled();
  });

  it("resolves configured price for authorized store", async () => {
    canInStoreMock.mockResolvedValue(true);
    findUniquePrice.mockResolvedValue(priceRow());
    const result = await resolveSellingPrice(operator, "st1", "sku1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.unitPrice).toBe(1500);
    expect(result.price?.unitPrice).toBe(1500);
  });

  it("missing price returns null unitPrice without error", async () => {
    canInStoreMock.mockResolvedValue(true);
    findUniquePrice.mockResolvedValue(null);
    const result = await resolveSellingPrice(operator, "st1", "sku1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.unitPrice).toBeNull();
    expect(result.price).toBeNull();
  });

  it("Store A lookup uses storeId — Store B is a different key", async () => {
    canInStoreMock.mockResolvedValue(true);
    findUniquePrice.mockResolvedValue(null);
    await resolveSellingPrice(operator, "stB", "sku1");
    expect(findUniquePrice).toHaveBeenCalledWith({
      where: { storeId_skuId: { storeId: "stB", skuId: "sku1" } },
    });
  });

  it("returns 404 for unknown store or sku", async () => {
    canInStoreMock.mockResolvedValue(true);
    findUniqueStore.mockResolvedValue(null);
    const missingStore = await resolveSellingPrice(operator, "missing", "sku1");
    expect(missingStore.ok).toBe(false);
    if (!missingStore.ok) expect(missingStore.status).toBe(404);

    findUniqueStore.mockResolvedValue({ id: "st1", organizationId: "org1" });
    findFirstSku.mockResolvedValue(null);
    const missingSku = await resolveSellingPrice(operator, "st1", "missing");
    expect(missingSku.ok).toBe(false);
    if (!missingSku.ok) expect(missingSku.status).toBe(404);
  });
});

describe("setStoreSkuPrice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findUniqueStore.mockResolvedValue({ id: "st1", organizationId: "org1" });
    findFirstSku.mockResolvedValue({ id: "sku1" });
    upsertPrice.mockResolvedValue(priceRow({ unitPrice: new Prisma.Decimal("1700") }));
  });

  it("denies unauthorized writers", async () => {
    canInStoreMock.mockResolvedValue(false);
    const result = await setStoreSkuPrice(outsider, {
      storeId: "st1",
      skuId: "sku1",
      unitPrice: 1700,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
    expect(upsertPrice).not.toHaveBeenCalled();
  });

  it("upserts current price for Store × SKU", async () => {
    canInStoreMock.mockResolvedValue(true);
    const result = await setStoreSkuPrice(operator, {
      storeId: "st1",
      skuId: "sku1",
      unitPrice: 1700,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.price.unitPrice).toBe(1700);
    expect(upsertPrice).toHaveBeenCalledWith({
      where: { storeId_skuId: { storeId: "st1", skuId: "sku1" } },
      create: {
        organizationId: "org1",
        storeId: "st1",
        skuId: "sku1",
        unitPrice: expect.any(Prisma.Decimal),
      },
      update: { unitPrice: expect.any(Prisma.Decimal) },
    });
  });

  it("rejects zero and negative prices without writing", async () => {
    canInStoreMock.mockResolvedValue(true);
    for (const unitPrice of [0, -5]) {
      const result = await setStoreSkuPrice(operator, {
        storeId: "st1",
        skuId: "sku1",
        unitPrice,
      });
      expect(result).toMatchObject({ ok: false, status: 400 });
    }
    expect(upsertPrice).not.toHaveBeenCalled();
  });

  it("same SKU can be priced independently per store", async () => {
    canInStoreMock.mockResolvedValue(true);
    upsertPrice
      .mockResolvedValueOnce(
        priceRow({
          storeId: "stA",
          unitPrice: new Prisma.Decimal("100"),
        }),
      )
      .mockResolvedValueOnce(
        priceRow({
          id: "price2",
          storeId: "stB",
          unitPrice: new Prisma.Decimal("200"),
        }),
      );

    const a = await setStoreSkuPrice(operator, {
      storeId: "stA",
      skuId: "sku1",
      unitPrice: 100,
    });
    const b = await setStoreSkuPrice(operator, {
      storeId: "stB",
      skuId: "sku1",
      unitPrice: 200,
    });
    expect(a.ok && a.price.unitPrice).toBe(100);
    expect(b.ok && b.price.unitPrice).toBe(200);
    expect(upsertPrice.mock.calls[0]![0].where.storeId_skuId.storeId).toBe(
      "stA",
    );
    expect(upsertPrice.mock.calls[1]![0].where.storeId_skuId.storeId).toBe(
      "stB",
    );
  });
});

describe("clearStoreSkuPrice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("denies unauthorized clear", async () => {
    canInStoreMock.mockResolvedValue(false);
    const result = await clearStoreSkuPrice(outsider, "st1", "sku1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
    expect(deletePrice).not.toHaveBeenCalled();
  });

  it("clears existing price without touching catalogue", async () => {
    canInStoreMock.mockResolvedValue(true);
    findUniquePrice.mockResolvedValue({ id: "price1" });
    deletePrice.mockResolvedValue({});
    const result = await clearStoreSkuPrice(operator, "st1", "sku1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.cleared).toBe(true);
    expect(deletePrice).toHaveBeenCalledWith({ where: { id: "price1" } });
  });

  it("idempotent when price already absent", async () => {
    canInStoreMock.mockResolvedValue(true);
    findUniquePrice.mockResolvedValue(null);
    const result = await clearStoreSkuPrice(operator, "st1", "sku1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.cleared).toBe(false);
    expect(deletePrice).not.toHaveBeenCalled();
  });
});

describe("price ownership uniqueness (schema contract)", () => {
  it("lookup and upsert always key on storeId + skuId", async () => {
    canInStoreMock.mockResolvedValue(true);
    findUniqueStore.mockResolvedValue({ id: "st1", organizationId: "org1" });
    findFirstSku.mockResolvedValue({ id: "sku1" });
    findUniquePrice.mockResolvedValue(null);
    upsertPrice.mockResolvedValue(priceRow());

    await resolveSellingPrice(operator, "st1", "sku1");
    await setStoreSkuPrice(operator, {
      storeId: "st1",
      skuId: "sku1",
      unitPrice: 10,
    });

    expect(findUniquePrice).toHaveBeenCalledWith({
      where: { storeId_skuId: { storeId: "st1", skuId: "sku1" } },
    });
    expect(upsertPrice.mock.calls[0]![0].where).toEqual({
      storeId_skuId: { storeId: "st1", skuId: "sku1" },
    });
  });
});
