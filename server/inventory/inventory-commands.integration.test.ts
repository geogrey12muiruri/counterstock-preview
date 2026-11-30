import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  findUniqueWarehouse,
  findUniqueSku,
  findUniqueConfig,
  findFirstMovement,
  transaction,
  canInStoreMock,
  applyStockChangeMock,
  assertCommitmentMock,
  evaluateCommitmentMock,
  lockShareMock,
} = vi.hoisted(() => ({
  assertCommitmentMock: vi.fn(),
  evaluateCommitmentMock: vi.fn(),
  lockShareMock: vi.fn(),
  findUniqueWarehouse: vi.fn(),
  findUniqueSku: vi.fn(),
  findUniqueConfig: vi.fn(),
  findFirstMovement: vi.fn(),
  transaction: vi.fn(),
  canInStoreMock: vi.fn(),
  applyStockChangeMock: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    warehouse: { findUnique: findUniqueWarehouse },
    sku: { findUnique: findUniqueSku, findFirst: findUniqueSku },
    productStoreConfiguration: { findUnique: findUniqueConfig },
    stockMovement: { findFirst: findFirstMovement },
    $transaction: transaction,
  },
}));

vi.mock("@/server/tenancy/store-access", () => ({
  canInStore: canInStoreMock,
}));

vi.mock("@/server/inventory/apply-stock-change", () => ({
  applyStockChange: applyStockChangeMock,
}));

vi.mock("@/server/catalogue/commitment-eligibility", () => ({
  assertCommitmentAllowed: assertCommitmentMock,
  evaluateCommitment: evaluateCommitmentMock,
}));

vi.mock("@/server/catalogue/sku-lock", () => ({
  lockSkusForShare: lockShareMock,
}));

import { InventoryError } from "@/server/inventory/inventory-errors";

import {
  initializeOpeningStock,
  receiveStock,
  adjustStock,
} from "@/server/inventory/inventory-commands";

const actor = { id: "u1", role: "admin" as const };

describe("inventory commands (mocked)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canInStoreMock.mockResolvedValue(true);
    findUniqueWarehouse.mockResolvedValue({
      id: "w1",
      storeId: "st1",
      status: "active",
      store: { organizationId: "org1" },
    });
    findUniqueSku.mockResolvedValue({
      id: "s1",
      organizationId: "org1",
      productId: "p1",
      product: {
        status: "active",
        type: "stocked",
        quantityMode: "discrete",
      },
    });
    findUniqueConfig.mockResolvedValue({ enabled: true });
    findFirstMovement.mockResolvedValue(null);
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const tx = {
        warehouse: { findUnique: findUniqueWarehouse },
        sku: { findFirst: findUniqueSku },
        stockMovement: { findFirst: findFirstMovement },
      };
      return fn(tx);
    });
    assertCommitmentMock.mockResolvedValue(new Map([["s1", "stocked"]]));
    evaluateCommitmentMock.mockResolvedValue({
      ok: true,
      productTypes: new Map([["s1", "stocked"]]),
    });
    lockShareMock.mockResolvedValue(undefined);
    applyStockChangeMock.mockResolvedValue({
      balanceId: "b1",
      quantityBefore: 0,
      quantityAfter: 100,
      quantityDelta: 100,
      movementId: "m1",
    });
  });

  it("opens stock once then rejects second opening", async () => {
    const first = await initializeOpeningStock(actor, {
      warehouseId: "w1",
      skuId: "s1",
      quantity: 100,
    });
    expect(first.ok).toBe(true);

    // Exclusivity is enforced inside applyStockChange (under the balance lock).
    applyStockChangeMock.mockRejectedValue(
      new InventoryError(
        "OPENING_ALREADY_SET",
        "Opening stock already set for this warehouse and SKU.",
        409,
      ),
    );

    const second = await initializeOpeningStock(actor, {
      warehouseId: "w1",
      skuId: "s1",
      quantity: 50,
    });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.code).toBe("OPENING_ALREADY_SET");
    expect(applyStockChangeMock).toHaveBeenCalled();
  });

  it("maps G1 unique-index P2002 (rehearsal fields-only meta) to OPENING_ALREADY_SET", async () => {
    const { Prisma } = await import("@prisma/client");
    applyStockChangeMock.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "6.19.0",
        meta: {
          modelName: "StockMovement",
          target: ["warehouseId", "skuId"],
        },
      }),
    );

    const result = await initializeOpeningStock(actor, {
      warehouseId: "w1",
      skuId: "s1",
      quantity: 10,
    });
    expect(result).toMatchObject({
      ok: false,
      status: 409,
      code: "OPENING_ALREADY_SET",
    });
  });

  it("does not map unrelated P2002 to OPENING_ALREADY_SET", async () => {
    const { Prisma } = await import("@prisma/client");
    applyStockChangeMock.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "6.19.0",
        meta: { modelName: "Sku", target: ["organizationId", "code"] },
      }),
    );

    await expect(
      initializeOpeningStock(actor, {
        warehouseId: "w1",
        skuId: "s1",
        quantity: 10,
      }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("receives stock after opening", async () => {
    findFirstMovement.mockResolvedValue({ id: "m-open" });
    applyStockChangeMock.mockResolvedValue({
      balanceId: "b1",
      quantityBefore: 100,
      quantityAfter: 150,
      quantityDelta: 50,
      movementId: "m2",
    });
    const result = await receiveStock(actor, {
      warehouseId: "w1",
      skuId: "s1",
      quantity: 50,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.quantityAfter).toBe(150);
  });

  it("rejects receive before opening", async () => {
    findFirstMovement.mockResolvedValue(null);
    const result = await receiveStock(actor, {
      warehouseId: "w1",
      skuId: "s1",
      quantity: 50,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("OPENING_REQUIRED");
    expect(applyStockChangeMock).not.toHaveBeenCalled();
  });

  it("adjusts by delta after opening", async () => {
    findFirstMovement.mockResolvedValue({ id: "m-open" });
    applyStockChangeMock.mockResolvedValue({
      balanceId: "b1",
      quantityBefore: 150,
      quantityAfter: 130,
      quantityDelta: -20,
      movementId: "m3",
    });
    const result = await adjustStock(actor, {
      warehouseId: "w1",
      skuId: "s1",
      mode: "delta",
      quantityDelta: -20,
      reasonCode: "DAMAGE",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.quantityBefore).toBe(150);
      expect(result.quantityAfter).toBe(130);
    }
  });

  it("rejects adjust before opening", async () => {
    findFirstMovement.mockResolvedValue(null);
    const result = await adjustStock(actor, {
      warehouseId: "w1",
      skuId: "s1",
      mode: "delta",
      quantityDelta: 5,
      reasonCode: "COUNT",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("OPENING_REQUIRED");
    expect(applyStockChangeMock).not.toHaveBeenCalled();
  });

  function productStatus(
    status: string,
    type = "stocked",
    quantityMode: "discrete" | "measured" = "discrete",
  ) {
    findUniqueSku.mockResolvedValue({
      id: "s1",
      organizationId: "org1",
      productId: "p1",
      product: { status, type, quantityMode },
    });
  }

  const stockInBlocked = {
    ok: false as const,
    code: "PRODUCT_STATUS_BLOCKED" as const,
    message: "discontinued",
  };

  it("opening and receive take the SKU share lock and the stock_in gate", async () => {
    findFirstMovement.mockResolvedValue({ id: "m-open" });
    await receiveStock(actor, { warehouseId: "w1", skuId: "s1", quantity: 1 });
    expect(lockShareMock).toHaveBeenCalledWith(expect.anything(), ["s1"]);
    expect(assertCommitmentMock).toHaveBeenCalledWith(expect.anything(), {
      organizationId: "org1",
      storeId: "st1",
      skuIds: ["s1"],
      operation: "stock_in",
    });
  });

  it("blocks manual receive when the stock_in gate fails", async () => {
    findFirstMovement.mockResolvedValue({ id: "m-open" });
    assertCommitmentMock.mockRejectedValue(
      new InventoryError("PRODUCT_STATUS_BLOCKED", "discontinued", 409),
    );
    const result = await receiveStock(actor, { warehouseId: "w1", skuId: "s1", quantity: 1 });
    expect(result).toMatchObject({ ok: false, code: "PRODUCT_STATUS_BLOCKED" });
    expect(applyStockChangeMock).not.toHaveBeenCalled();
  });

  it("allows adjust down (write-off) for a discontinued product without the stock_in gate", async () => {
    productStatus("discontinued");
    findFirstMovement.mockResolvedValue({ id: "m-open" });
    evaluateCommitmentMock.mockResolvedValue(stockInBlocked);
    const result = await adjustStock(actor, {
      warehouseId: "w1",
      skuId: "s1",
      mode: "delta",
      quantityDelta: -3,
      reasonCode: "DAMAGE",
    });
    expect(result.ok).toBe(true);
    expect(applyStockChangeMock).toHaveBeenCalled();
  });

  it("blocks adjust up for a discontinued product (stock_in gate)", async () => {
    productStatus("discontinued");
    findFirstMovement.mockResolvedValue({ id: "m-open" });
    evaluateCommitmentMock.mockResolvedValue(stockInBlocked);
    const result = await adjustStock(actor, {
      warehouseId: "w1",
      skuId: "s1",
      mode: "delta",
      quantityDelta: 3,
      reasonCode: "COUNT",
    });
    expect(result).toMatchObject({ ok: false, code: "PRODUCT_STATUS_BLOCKED" });
    expect(applyStockChangeMock).not.toHaveBeenCalled();
  });

  it("setTo decides by the delta computed under the balance lock", async () => {
    productStatus("discontinued");
    findFirstMovement.mockResolvedValue({ id: "m-open" });
    evaluateCommitmentMock.mockResolvedValue(stockInBlocked);
    applyStockChangeMock.mockImplementation(
      async (_tx: unknown, input: { assertDelta?: (d: number) => void }) => {
        input.assertDelta?.(currentDelta);
        return {
          balanceId: "b1",
          quantityBefore: 10,
          quantityAfter: 10 + currentDelta,
          quantityDelta: currentDelta,
          movementId: "m9",
        };
      },
    );
    let currentDelta = -4;
    const down = await adjustStock(actor, {
      warehouseId: "w1",
      skuId: "s1",
      mode: "setTo",
      countedQuantity: 6,
      reasonCode: "COUNT",
    });
    expect(down.ok).toBe(true);

    currentDelta = 5;
    const up = await adjustStock(actor, {
      warehouseId: "w1",
      skuId: "s1",
      mode: "setTo",
      countedQuantity: 15,
      reasonCode: "COUNT",
    });
    expect(up).toMatchObject({ ok: false, code: "PRODUCT_STATUS_BLOCKED" });
  });

  it("blocks any adjustment of a non-stocked product (physical gate)", async () => {
    productStatus("active", "non_stocked");
    findFirstMovement.mockResolvedValue({ id: "m-open" });
    const result = await adjustStock(actor, {
      warehouseId: "w1",
      skuId: "s1",
      mode: "delta",
      quantityDelta: -1,
      reasonCode: "DAMAGE",
    });
    expect(result).toMatchObject({ ok: false, code: "SKU_NOT_STOCKABLE" });
  });

  it("rejects when forbidden", async () => {
    canInStoreMock.mockResolvedValue(false);
    const result = await receiveStock(actor, {
      warehouseId: "w1",
      skuId: "s1",
      quantity: 1,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("FORBIDDEN");
  });

  describe("quantityMode enforcement", () => {
    it("rejects fractional opening for discrete products without writing", async () => {
      const result = await initializeOpeningStock(actor, {
        warehouseId: "w1",
        skuId: "s1",
        quantity: 1.5,
      });
      expect(result).toMatchObject({ ok: false, code: "INVALID_QUANTITY" });
      expect(applyStockChangeMock).not.toHaveBeenCalled();
    });

    it("rejects fractional receive for discrete products without writing", async () => {
      findFirstMovement.mockResolvedValue({ id: "m-open" });
      const result = await receiveStock(actor, {
        warehouseId: "w1",
        skuId: "s1",
        quantity: 2.25,
      });
      expect(result).toMatchObject({ ok: false, code: "INVALID_QUANTITY" });
      expect(applyStockChangeMock).not.toHaveBeenCalled();
    });

    it("rejects fractional positive adjustment for discrete products", async () => {
      findFirstMovement.mockResolvedValue({ id: "m-open" });
      const result = await adjustStock(actor, {
        warehouseId: "w1",
        skuId: "s1",
        mode: "delta",
        quantityDelta: 0.5,
        reasonCode: "FOUND",
      });
      expect(result).toMatchObject({ ok: false, code: "INVALID_QUANTITY" });
      expect(applyStockChangeMock).not.toHaveBeenCalled();
    });

    it("rejects fractional negative adjustment for discrete products", async () => {
      findFirstMovement.mockResolvedValue({ id: "m-open" });
      const result = await adjustStock(actor, {
        warehouseId: "w1",
        skuId: "s1",
        mode: "delta",
        quantityDelta: -1.5,
        reasonCode: "DAMAGE",
      });
      expect(result).toMatchObject({ ok: false, code: "INVALID_QUANTITY" });
      expect(applyStockChangeMock).not.toHaveBeenCalled();
    });

    it("rejects fractional setTo for discrete products", async () => {
      findFirstMovement.mockResolvedValue({ id: "m-open" });
      const result = await adjustStock(actor, {
        warehouseId: "w1",
        skuId: "s1",
        mode: "setTo",
        countedQuantity: 10.25,
        reasonCode: "COUNT",
      });
      expect(result).toMatchObject({ ok: false, code: "INVALID_QUANTITY" });
      expect(applyStockChangeMock).not.toHaveBeenCalled();
    });

    it("accepts whole-number discrete adjustment", async () => {
      findFirstMovement.mockResolvedValue({ id: "m-open" });
      applyStockChangeMock.mockResolvedValue({
        balanceId: "b1",
        quantityBefore: 10,
        quantityAfter: 12,
        quantityDelta: 2,
        movementId: "m-adj",
      });
      const result = await adjustStock(actor, {
        warehouseId: "w1",
        skuId: "s1",
        mode: "delta",
        quantityDelta: 2,
        reasonCode: "FOUND",
      });
      expect(result.ok).toBe(true);
      expect(applyStockChangeMock).toHaveBeenCalled();
    });

    it("accepts fractional measured opening, receive and adjustment", async () => {
      productStatus("active", "stocked", "measured");
      const open = await initializeOpeningStock(actor, {
        warehouseId: "w1",
        skuId: "s1",
        quantity: 4.5,
      });
      expect(open.ok).toBe(true);

      findFirstMovement.mockResolvedValue({ id: "m-open" });
      applyStockChangeMock.mockResolvedValue({
        balanceId: "b1",
        quantityBefore: 4.5,
        quantityAfter: 9,
        quantityDelta: 4.5,
        movementId: "m-r",
      });
      const recv = await receiveStock(actor, {
        warehouseId: "w1",
        skuId: "s1",
        quantity: 4.5,
      });
      expect(recv.ok).toBe(true);

      applyStockChangeMock.mockResolvedValue({
        balanceId: "b1",
        quantityBefore: 9,
        quantityAfter: 8.5,
        quantityDelta: -0.5,
        movementId: "m-a",
      });
      const adj = await adjustStock(actor, {
        warehouseId: "w1",
        skuId: "s1",
        mode: "delta",
        quantityDelta: -0.5,
        reasonCode: "DAMAGE",
      });
      expect(adj.ok).toBe(true);
    });

    it("rejects measured quantities finer than 4 decimal places on adjust", async () => {
      productStatus("active", "stocked", "measured");
      findFirstMovement.mockResolvedValue({ id: "m-open" });
      const result = await adjustStock(actor, {
        warehouseId: "w1",
        skuId: "s1",
        mode: "delta",
        quantityDelta: 1.12345,
        reasonCode: "FOUND",
      });
      expect(result).toMatchObject({ ok: false, code: "INVALID_QUANTITY" });
      expect(applyStockChangeMock).not.toHaveBeenCalled();
    });
  });
});
