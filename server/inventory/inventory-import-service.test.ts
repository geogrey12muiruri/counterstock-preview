import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  canInStoreMock,
  findUniqueStore,
  findManyWarehouse,
  findFirstSku,
  findUniqueConfig,
  openingMock,
  receiveMock,
} = vi.hoisted(() => ({
  canInStoreMock: vi.fn(),
  findUniqueStore: vi.fn(),
  findManyWarehouse: vi.fn(),
  findFirstSku: vi.fn(),
  findUniqueConfig: vi.fn(),
  openingMock: vi.fn(),
  receiveMock: vi.fn(),
}));

vi.mock("@/server/tenancy/store-access", () => ({
  canInStore: canInStoreMock,
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    store: { findUnique: findUniqueStore },
    warehouse: { findMany: findManyWarehouse },
    sku: { findFirst: findFirstSku },
    productStoreConfiguration: { findUnique: findUniqueConfig },
  },
}));

vi.mock("@/server/inventory/inventory-commands", () => ({
  initializeOpeningStock: openingMock,
  receiveStock: receiveMock,
}));

import { commitInventoryImport } from "@/server/inventory/inventory-import-service";

const actor = { id: "u1", role: "admin" as const };

describe("commitInventoryImport", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canInStoreMock.mockResolvedValue(true);
    findUniqueStore.mockResolvedValue({ organizationId: "org1" });
    findManyWarehouse.mockResolvedValue([
      { id: "w1", name: "Main warehouse", code: "MAIN", status: "active" },
    ]);
    findFirstSku.mockResolvedValue({
      id: "s1",
      productId: "p1",
      product: { type: "stocked", status: "active" },
    });
    findUniqueConfig.mockResolvedValue({ enabled: true });
    openingMock.mockResolvedValue({
      ok: true,
      balanceId: "b1",
      warehouseId: "w1",
      skuId: "s1",
      quantityBefore: 0,
      quantityAfter: 10,
      quantityDelta: 10,
      movementId: "m1",
    });
    receiveMock.mockResolvedValue({
      ok: true,
      balanceId: "b1",
      warehouseId: "w1",
      skuId: "s1",
      quantityBefore: 10,
      quantityAfter: 15,
      quantityDelta: 5,
      movementId: "m2",
    });
  });

  it("commits opening rows via initializeOpeningStock", async () => {
    const result = await commitInventoryImport(actor, {
      storeId: "st1",
      csvText: "warehouse,sku,quantity,mode\nMain warehouse,SKU-1,10,opening\n",
      defaultMode: "opening",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.succeeded).toBe(1);
    expect(openingMock).toHaveBeenCalledOnce();
    expect(receiveMock).not.toHaveBeenCalled();
    expect(findFirstSku).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: "org1" }),
      }),
    );
  });

  it("rejects duplicate warehouse+sku in file before any command", async () => {
    const result = await commitInventoryImport(actor, {
      storeId: "st1",
      csvText:
        "warehouse,sku,quantity\nMain warehouse,SKU-1,10\nMain warehouse,SKU-1,5\n",
      defaultMode: "opening",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(422);
    expect(openingMock).not.toHaveBeenCalled();
  });

  it("routes receipt mode to receiveStock", async () => {
    const result = await commitInventoryImport(actor, {
      storeId: "st1",
      csvText: "warehouse,sku,quantity,mode\nMAIN,SKU-1,5,receipt\n",
      defaultMode: "opening",
    });
    expect(result.ok).toBe(true);
    expect(receiveMock).toHaveBeenCalledOnce();
    expect(openingMock).not.toHaveBeenCalled();
  });

  it("fails closed when SKU code is not in the store organization", async () => {
    findFirstSku.mockResolvedValue(null);
    const result = await commitInventoryImport(actor, {
      storeId: "st1",
      csvText: "warehouse,sku,quantity,mode\nMAIN,OTHER-ORG-SKU,5,opening\n",
      defaultMode: "opening",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.succeeded).toBe(0);
    expect(result.report.failed).toBe(1);
    expect(result.report.results[0]?.ok).toBe(false);
    if (result.report.results[0]?.ok === false) {
      expect(result.report.results[0].code).toBe("SKU_NOT_FOUND");
    }
    expect(openingMock).not.toHaveBeenCalled();
    expect(findFirstSku).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: "org1" }),
      }),
    );
  });
});
