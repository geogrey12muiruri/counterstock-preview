import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const {
  findUniqueProduct,
  findManyConfig,
  findManyBalance,
  countMovement,
  findManyMovement,
  findUniquePrice,
  findFirstReceiptLine,
  countPurchaseOrder,
  canInStoreMock,
} = vi.hoisted(() => ({
  findUniqueProduct: vi.fn(),
  findManyConfig: vi.fn(),
  findManyBalance: vi.fn(),
  countMovement: vi.fn(),
  findManyMovement: vi.fn(),
  findUniquePrice: vi.fn(),
  findFirstReceiptLine: vi.fn(),
  countPurchaseOrder: vi.fn(),
  canInStoreMock: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    product: { findFirst: findUniqueProduct, findUnique: findUniqueProduct },
    productStoreConfiguration: { findMany: findManyConfig },
    inventoryBalance: { findMany: findManyBalance },
    stockMovement: {
      count: countMovement,
      findMany: findManyMovement,
    },
    storeSkuSellPrice: { findUnique: findUniquePrice },
    purchaseReceiptLine: { findFirst: findFirstReceiptLine },
    purchaseOrder: { count: countPurchaseOrder },
  },
}));

vi.mock("@/server/tenancy/store-access", () => ({
  canInStore: canInStoreMock,
  resolveStoreAccess: vi.fn(async () => ({
    storeId: "st1",
    organizationId: "org1",
    organizationRole: "OWNER",
    storeAccess: "org_wide",
    organizationStatus: "active",
  })),
}));

vi.mock("@/server/catalogue/catalogue-context", () => {
  return {
    resolveCatalogueContext: vi.fn(async () => ({
      ok: true as const,
      organizationId: "org1",
      canWrite: true,
      context: {
        userId: "u1",
        organizationId: "org1",
        membershipId: "om1",
        organizationRole: "OWNER" as const,
        organizationStatus: "active" as const,
        entitlements: {
          plan: "business" as const,
          maxStores: null,
          maxSeats: null,
          subscriptionStatus: "active",
        },
      },
      storeId: "st1",
    })),
  };
});

vi.mock("@/lib/rbac", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/rbac")>();
  return {
    ...actual,
    can: vi.fn((user: { role: string }, permission: string) =>
      actual.can(user as never, permission as never),
    ),
  };
});

import { can } from "@/lib/rbac";
import { resolveCatalogueContext } from "@/server/catalogue/catalogue-context";
import { getProductHubDetail } from "@/server/catalogue/product-hub-query";

const reader = { id: "u1", role: "user" as const };

function baseProduct() {
  return {
    id: "p1",
    name: "Demo Headphones",
    description: "Sample",
    type: "stocked" as const,
    status: "active" as const,
    categoryId: "cat1",
    trackingPolicy: "none" as const,
    isStockable: true,
    isSellable: true,
    isPurchasable: true,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    category: { id: "cat1", name: "Electronics" },
    sku: { id: "s1", code: "PRD-DEMO" },
  };
}

describe("getProductHubDetail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canInStoreMock.mockResolvedValue(true);
    findManyConfig.mockResolvedValue([]);
    findManyBalance.mockResolvedValue([]);
    countMovement.mockResolvedValue(0);
    findManyMovement.mockResolvedValue([]);
    findUniquePrice.mockResolvedValue(null);
    findFirstReceiptLine.mockResolvedValue(null);
    countPurchaseOrder.mockResolvedValue(0);
  });

  it("rejects without organization catalogue access", async () => {
    vi.mocked(resolveCatalogueContext).mockResolvedValueOnce({
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Forbidden",
    });
    const result = await getProductHubDetail(reader, "p1", {
      storeId: "st1",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
    expect(findUniqueProduct).not.toHaveBeenCalled();
  });

  it("returns 404 for unknown product", async () => {
    findUniqueProduct.mockResolvedValue(null);
    const result = await getProductHubDetail(reader, "missing", {
      storeId: "st1",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(404);
      expect(result.error).toMatch(/not found/i);
    }
  });

  it("returns global identity and aggregates warehouse stock for active store", async () => {
    findUniqueProduct.mockResolvedValue(baseProduct());
    findManyConfig.mockResolvedValue([
      {
        storeId: "st1",
        enabled: true,
        salesEnabled: true,
        purchasingEnabled: false,
        reorderPoint: new Prisma.Decimal(10),
        reorderQuantity: new Prisma.Decimal(20),
        store: { id: "st1", name: "Demo Store", code: "DEMO-01" },
      },
      {
        storeId: "st2",
        enabled: false,
        salesEnabled: true,
        purchasingEnabled: true,
        reorderPoint: null,
        reorderQuantity: null,
        store: { id: "st2", name: "Other", code: "OTH" },
      },
    ]);
    canInStoreMock.mockImplementation(
      async (_u: unknown, _perm: string, storeId: string) => storeId === "st1",
    );
    findManyBalance.mockResolvedValue([
      {
        id: "b1",
        warehouseId: "w1",
        quantityOnHand: new Prisma.Decimal(100),
        quantityReserved: new Prisma.Decimal(20),
        warehouse: { id: "w1", name: "Main", status: "active" },
      },
      {
        id: "b2",
        warehouseId: "w2",
        quantityOnHand: new Prisma.Decimal(40),
        quantityReserved: new Prisma.Decimal(5),
        warehouse: { id: "w2", name: "Sat", status: "active" },
      },
    ]);
    countMovement.mockResolvedValue(1);
    findManyMovement.mockResolvedValue([
      {
        id: "m1",
        movementType: "SALE",
        quantityDelta: new Prisma.Decimal(-2),
        quantityBefore: new Prisma.Decimal(100),
        quantityAfter: new Prisma.Decimal(98),
        reasonCode: null,
        notes: null,
        warehouseId: "w1",
        createdAt: new Date("2026-03-01T12:00:00.000Z"),
        warehouse: { id: "w1", name: "Main" },
        createdBy: { name: "Admin", email: "admin@bkg.local" },
      },
    ]);

    const result = await getProductHubDetail(reader, "p1", {
      storeId: "st1",
      movementsPage: 1,
      movementsPageSize: 25,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.hub.product.skuCode).toBe("PRD-DEMO");
    expect(result.hub.product.categoryName).toBe("Electronics");
    expect(result.hub.canReadStock).toBe(true);
    expect(result.hub.storeConfigs).toHaveLength(1);
    expect(result.hub.storeConfigs[0]!.isActiveStore).toBe(true);

    expect(result.hub.inventory).not.toBeNull();
    expect(result.hub.inventory!.totalOnHand).toBe(140);
    expect(result.hub.inventory!.totalReserved).toBe(25);
    expect(result.hub.inventory!.totalAvailable).toBe(115);
    expect(result.hub.inventory!.warehouses).toHaveLength(2);
    expect(result.hub.inventory!.warehouses[0]!.quantityAvailable).toBe(80);
    expect(result.hub.inventory!.warehouses[0]!.stockStatus).toBe("ok");
    expect(result.hub.inventory!.warehouses[1]!.stockStatus).toBe("ok");

    expect(findManyBalance).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          skuId: "s1",
          warehouse: { storeId: "st1" },
        },
      }),
    );

    expect(result.hub.movements).not.toBeNull();
    expect(result.hub.movements!.total).toBe(1);
    expect(result.hub.movements!.items[0]!.movementType).toBe("SALE");
    expect(result.hub.movements!.items[0]!.quantityDelta).toBe(-2);

    expect(result.hub.pricing.canRead).toBe(true);
    expect(result.hub.pricing.canWrite).toBe(true);
    expect(result.hub.pricing.unitPrice).toBeNull();
    expect(result.hub.purchasing.canRead).toBe(true);
    expect(result.hub.purchasing.lastReceivedUnitCost).toBeNull();
    expect(result.hub.purchasing.openPurchaseOrderCount).toBe(0);
  });

  it("includes current store sell price when configured", async () => {
    findUniqueProduct.mockResolvedValue(baseProduct());
    findManyConfig.mockResolvedValue([]);
    findUniquePrice.mockResolvedValue({
      id: "price1",
      storeId: "st1",
      skuId: "s1",
      unitPrice: new Prisma.Decimal("199.5"),
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-02-01T00:00:00.000Z"),
    });

    const result = await getProductHubDetail(reader, "p1", {
      storeId: "st1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.hub.pricing.unitPrice).toBe(199.5);
    expect(result.hub.pricing.updatedAt).toBe("2026-02-01T00:00:00.000Z");
    expect(findUniquePrice).toHaveBeenCalledWith({
      where: { storeId_skuId: { storeId: "st1", skuId: "s1" } },
    });
  });

  it("exposes empty pricing state when pricing.read is denied", async () => {
    findUniqueProduct.mockResolvedValue(baseProduct());
    findManyConfig.mockResolvedValue([]);
    canInStoreMock.mockImplementation(
      async (_u: unknown, perm: string) =>
        perm !== "pricing.read" && perm !== "pricing.write",
    );

    const result = await getProductHubDetail(reader, "p1", {
      storeId: "st1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.hub.pricing.canRead).toBe(false);
    expect(result.hub.pricing.canWrite).toBe(false);
    expect(result.hub.pricing.unitPrice).toBeNull();
    expect(findUniquePrice).not.toHaveBeenCalled();
  });

  it("omits inventory when stock.read is denied for active store", async () => {
    findUniqueProduct.mockResolvedValue(baseProduct());
    findManyConfig.mockResolvedValue([]);
    canInStoreMock.mockImplementation(
      async (_u: unknown, perm: string) => perm !== "stock.read",
    );

    const result = await getProductHubDetail(reader, "p1", {
      storeId: "st1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.hub.canReadStock).toBe(false);
    expect(result.hub.inventory).toBeNull();
    expect(result.hub.movements).toBeNull();
    expect(findManyBalance).not.toHaveBeenCalled();
    expect(result.hub.pricing.canRead).toBe(true);
  });

  it("classifies warehouse stockStatus with active-store reorder point", async () => {
    findUniqueProduct.mockResolvedValue(baseProduct());
    findManyConfig.mockResolvedValue([
      {
        storeId: "st1",
        enabled: true,
        salesEnabled: true,
        purchasingEnabled: true,
        reorderPoint: new Prisma.Decimal(10),
        reorderQuantity: null,
        store: { id: "st1", name: "Demo Store", code: "DEMO-01" },
      },
    ]);
    findManyBalance.mockResolvedValue([
      {
        id: "b-zero",
        warehouseId: "w0",
        quantityOnHand: new Prisma.Decimal(0),
        quantityReserved: new Prisma.Decimal(0),
        warehouse: { id: "w0", name: "Empty", status: "active" },
      },
      {
        id: "b-low",
        warehouseId: "w1",
        quantityOnHand: new Prisma.Decimal(5),
        quantityReserved: new Prisma.Decimal(0),
        warehouse: { id: "w1", name: "Low", status: "active" },
      },
      {
        id: "b-ok",
        warehouseId: "w2",
        quantityOnHand: new Prisma.Decimal(50),
        quantityReserved: new Prisma.Decimal(2),
        warehouse: { id: "w2", name: "Ok", status: "active" },
      },
    ]);

    const result = await getProductHubDetail(reader, "p1", {
      storeId: "st1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const byName = Object.fromEntries(
      result.hub.inventory!.warehouses.map((w) => [w.warehouseName, w]),
    );
    expect(byName.Empty!.stockStatus).toBe("zero");
    expect(byName.Low!.stockStatus).toBe("low");
    expect(byName.Ok!.stockStatus).toBe("ok");
    expect(result.hub.inventory!.totalAvailable).toBe(53);
  });
});
