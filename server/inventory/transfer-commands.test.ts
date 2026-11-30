import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const {
  findUniqueWarehouse,
  findUniqueSku,
  findUniqueConfig,
  findUniqueTransfer,
  findFirstMovement,
  createTransfer,
  updateTransfer,
  deleteManyLines,
  createManyLines,
  updateLine,
  transaction,
  canInStoreMock,
  applyStockChangeMock,
  executeRaw,
  queryRaw,
  assertCommitmentMock,
  loadProductStateMock,
} = vi.hoisted(() => ({
  assertCommitmentMock: vi.fn(),
  loadProductStateMock: vi.fn(),
  findUniqueWarehouse: vi.fn(),
  findUniqueSku: vi.fn(),
  findUniqueConfig: vi.fn(),
  findUniqueTransfer: vi.fn(),
  findFirstMovement: vi.fn(),
  createTransfer: vi.fn(),
  updateTransfer: vi.fn(),
  deleteManyLines: vi.fn(),
  createManyLines: vi.fn(),
  updateLine: vi.fn(),
  transaction: vi.fn(),
  canInStoreMock: vi.fn(),
  applyStockChangeMock: vi.fn(),
  executeRaw: vi.fn(),
  queryRaw: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    warehouse: { findUnique: findUniqueWarehouse },
    store: { findUnique: vi.fn(async () => ({ organizationId: "st-org" })) },
    sku: { findUnique: findUniqueSku, findFirst: findUniqueSku },
    productStoreConfiguration: { findUnique: findUniqueConfig },
    stockTransfer: {
      create: createTransfer,
      findUnique: findUniqueTransfer,
      update: updateTransfer,
    },
    stockTransferLine: {
      deleteMany: deleteManyLines,
      createMany: createManyLines,
      update: updateLine,
    },
    stockMovement: { findFirst: findFirstMovement },
    $transaction: transaction,
    $executeRaw: executeRaw,
    $queryRaw: queryRaw,
  },
}));

vi.mock("@/server/tenancy/store-access", () => ({
  canInStore: canInStoreMock,
}));

vi.mock("@/server/inventory/apply-stock-change", () => ({
  applyStockChange: applyStockChangeMock,
}));

vi.mock("@/server/catalogue/commitment-eligibility", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/catalogue/commitment-eligibility")>();
  return {
    ...actual,
    assertCommitmentAllowed: assertCommitmentMock,
    loadSkuProductState: loadProductStateMock,
  };
});

import {
  cancelTransfer,
  createTransfer as createTransferCmd,
  receiveTransfer,
  shipTransfer,
} from "@/server/inventory/transfer-commands";

const actor = { id: "u1", role: "admin" as const };

const whMain = {
  id: "w-main",
  storeId: "st1",
  status: "active",
  name: "Main",
  store: { organizationId: "st-org" },
};
const whShop = {
  id: "w-shop",
  storeId: "st1",
  status: "active",
  name: "Shop 2",
  store: { organizationId: "st-org" },
};

function mockSkuOk() {
  findUniqueSku.mockResolvedValue({
    id: "s1",
    productId: "p1",
    product: {
      status: "active",
      type: "stocked",
    },
  });
  findUniqueConfig.mockResolvedValue({ enabled: true });
}

describe("transfer commands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canInStoreMock.mockResolvedValue(true);
    mockSkuOk();
    findUniqueWarehouse.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === "w-main") return whMain;
      if (where.id === "w-shop") return whShop;
      if (where.id === "w-other-store") {
        return {
          id: "w-other-store",
          storeId: "st2",
          status: "active",
          name: "Other",
        };
      }
      return null;
    });
    createTransfer.mockResolvedValue({ id: "t1", status: "DRAFT" });
    applyStockChangeMock.mockResolvedValue({
      balanceId: "b1",
      quantityBefore: 100,
      quantityAfter: 90,
      quantityDelta: -10,
      movementId: "m1",
    });
    executeRaw.mockResolvedValue(undefined);
    queryRaw.mockResolvedValue([
      {
        quantityOnHand: new Prisma.Decimal(100),
        quantityReserved: new Prisma.Decimal(0),
      },
    ]);
    findFirstMovement.mockResolvedValue({ id: "open1" });
    assertCommitmentMock.mockResolvedValue(new Map([["s1", "stocked"]]));
    loadProductStateMock.mockResolvedValue(
      new Map([
        [
          "s1",
          {
            type: "stocked",
            status: "active",
            quantityMode: "discrete",
            unitLabel: null,
          },
        ],
      ]),
    );

    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const tx = {
        stockTransfer: {
          create: createTransfer,
          findUnique: findUniqueTransfer,
          update: updateTransfer,
        },
        stockTransferLine: {
          deleteMany: deleteManyLines,
          createMany: createManyLines,
          update: updateLine,
        },
        stockMovement: { findFirst: findFirstMovement },
        $executeRaw: executeRaw,
        $queryRaw: queryRaw,
      };
      return fn(tx);
    });
  });

  it("creates a draft transfer", async () => {
    const result = await createTransferCmd(actor, {
      fromWarehouseId: "w-main",
      toWarehouseId: "w-shop",
      lines: [{ skuId: "s1", quantity: 10 }],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.transferId).toBe("t1");
      expect(result.status).toBe("DRAFT");
    }
    expect(createTransfer).toHaveBeenCalledOnce();
    expect(createTransfer).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: "st-org",
          storeId: "st1",
          lines: {
            create: [expect.objectContaining({ organizationId: "st-org", skuId: "s1" })],
          },
        }),
      }),
    );
  });

  it("rejects fractional quantity for discrete transfer lines", async () => {
    const result = await createTransferCmd(actor, {
      fromWarehouseId: "w-main",
      toWarehouseId: "w-shop",
      lines: [{ skuId: "s1", quantity: 1.5 }],
    });
    expect(result).toMatchObject({ ok: false, code: "INVALID_QUANTITY" });
    expect(createTransfer).not.toHaveBeenCalled();
  });

  it("rejects same warehouse", async () => {
    const result = await createTransferCmd(actor, {
      fromWarehouseId: "w-main",
      toWarehouseId: "w-main",
      lines: [{ skuId: "s1", quantity: 1 }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("TRANSFER_SAME_WAREHOUSE");
  });

  it("rejects cross-store", async () => {
    const result = await createTransferCmd(actor, {
      fromWarehouseId: "w-main",
      toWarehouseId: "w-other-store",
      lines: [{ skuId: "s1", quantity: 1 }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("TRANSFER_CROSS_STORE");
  });

  it("rejects duplicate SKUs", async () => {
    const result = await createTransferCmd(actor, {
      fromWarehouseId: "w-main",
      toWarehouseId: "w-shop",
      lines: [
        { skuId: "s1", quantity: 1 },
        { skuId: "s1", quantity: 2 },
      ],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("TRANSFER_DUPLICATE_SKU");
  });

  it("ships with TRANSFER_OUT when stock available", async () => {
    findUniqueTransfer.mockResolvedValue({
      id: "t1",
      status: "DRAFT",
      fromWarehouseId: "w-main",
      toWarehouseId: "w-shop",
      notes: null,
      lines: [
        {
          id: "l1",
          skuId: "s1",
          quantityRequested: new Prisma.Decimal(10),
          quantityShipped: null,
        },
      ],
      fromWarehouse: whMain,
      toWarehouse: whShop,
    });
    updateTransfer.mockResolvedValue({});
    updateLine.mockResolvedValue({});

    const result = await shipTransfer(actor, "t1");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.status).toBe("IN_TRANSIT");
    expect(applyStockChangeMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        movementType: "TRANSFER_OUT",
        quantityDelta: -10,
        referenceType: "stock_transfer",
        referenceId: "t1",
      }),
    );
  });

  it("rejects ship when insufficient available", async () => {
    findUniqueTransfer.mockResolvedValue({
      id: "t1",
      status: "DRAFT",
      fromWarehouseId: "w-main",
      toWarehouseId: "w-shop",
      notes: null,
      lines: [
        {
          id: "l1",
          skuId: "s1",
          quantityRequested: new Prisma.Decimal(50),
          quantityShipped: null,
        },
      ],
      fromWarehouse: whMain,
      toWarehouse: whShop,
    });
    queryRaw.mockResolvedValue([
      {
        quantityOnHand: new Prisma.Decimal(10),
        quantityReserved: new Prisma.Decimal(0),
      },
    ]);

    const result = await shipTransfer(actor, "t1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("INSUFFICIENT_STOCK");
    expect(applyStockChangeMock).not.toHaveBeenCalled();
  });

  it("rejects receive without destination opening", async () => {
    findUniqueTransfer.mockResolvedValue({
      id: "t1",
      status: "IN_TRANSIT",
      fromWarehouseId: "w-main",
      toWarehouseId: "w-shop",
      notes: null,
      lines: [
        {
          id: "l1",
          skuId: "s1",
          quantityRequested: new Prisma.Decimal(10),
          quantityShipped: new Prisma.Decimal(10),
        },
      ],
      fromWarehouse: whMain,
      toWarehouse: whShop,
    });
    findFirstMovement.mockResolvedValue(null);

    const result = await receiveTransfer(actor, "t1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("OPENING_REQUIRED");
    expect(applyStockChangeMock).not.toHaveBeenCalled();
  });

  it("receives with TRANSFER_IN when opening exists", async () => {
    findUniqueTransfer.mockResolvedValue({
      id: "t1",
      status: "IN_TRANSIT",
      fromWarehouseId: "w-main",
      toWarehouseId: "w-shop",
      notes: null,
      lines: [
        {
          id: "l1",
          skuId: "s1",
          quantityRequested: new Prisma.Decimal(10),
          quantityShipped: new Prisma.Decimal(10),
        },
      ],
      fromWarehouse: whMain,
      toWarehouse: whShop,
    });
    updateTransfer.mockResolvedValue({});
    applyStockChangeMock.mockResolvedValue({
      balanceId: "b2",
      quantityBefore: 0,
      quantityAfter: 10,
      quantityDelta: 10,
      movementId: "m2",
    });

    const result = await receiveTransfer(actor, "t1");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.status).toBe("COMPLETED");
    expect(applyStockChangeMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        movementType: "TRANSFER_IN",
        quantityDelta: 10,
        warehouseId: "w-shop",
      }),
    );
  });

  it("cancels in-transit and restocks source", async () => {
    findUniqueTransfer.mockResolvedValue({
      id: "t1",
      status: "IN_TRANSIT",
      fromWarehouseId: "w-main",
      toWarehouseId: "w-shop",
      notes: null,
      lines: [
        {
          id: "l1",
          skuId: "s1",
          quantityRequested: new Prisma.Decimal(10),
          quantityShipped: new Prisma.Decimal(10),
        },
      ],
      fromWarehouse: whMain,
    });
    updateTransfer.mockResolvedValue({});
    applyStockChangeMock.mockResolvedValue({
      balanceId: "b1",
      quantityBefore: 90,
      quantityAfter: 100,
      quantityDelta: 10,
      movementId: "m3",
    });

    const result = await cancelTransfer(actor, "t1", { reason: "Aborted" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.status).toBe("CANCELLED");
    expect(applyStockChangeMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        movementType: "TRANSFER_IN",
        warehouseId: "w-main",
        quantityDelta: 10,
      }),
    );
  });

  it("rejects cancel of completed transfer", async () => {
    findUniqueTransfer.mockResolvedValue({
      id: "t1",
      status: "COMPLETED",
      fromWarehouseId: "w-main",
      toWarehouseId: "w-shop",
      notes: null,
      lines: [],
      fromWarehouse: whMain,
    });

    const result = await cancelTransfer(actor, "t1", {});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("TRANSFER_INVALID_STATUS");
  });

  function inTransit(status = "IN_TRANSIT") {
    return {
      id: "t1",
      status,
      fromWarehouseId: "w-main",
      toWarehouseId: "w-shop",
      notes: null,
      lines: [
        {
          id: "l1",
          skuId: "s1",
          quantityRequested: new Prisma.Decimal(10),
          quantityShipped: status === "DRAFT" ? null : new Prisma.Decimal(10),
        },
      ],
      fromWarehouse: whMain,
      toWarehouse: whShop,
    };
  }

  it("create applies the transfer commitment gate once for the shared store", async () => {
    await createTransferCmd(actor, {
      fromWarehouseId: "w-main",
      toWarehouseId: "w-shop",
      lines: [{ skuId: "s1", quantity: 10 }],
    });
    expect(assertCommitmentMock).toHaveBeenCalledTimes(1);
    expect(assertCommitmentMock).toHaveBeenCalledWith(expect.anything(), {
      organizationId: "st-org",
      storeId: "st1",
      skuIds: ["s1"],
      operation: "transfer",
      lock: "share",
    });
  });

  it("ship is the authoritative transfer gate (share lock) and blocks on failure", async () => {
    const { InventoryError } = await import("@/server/inventory/inventory-errors");
    findUniqueTransfer.mockResolvedValue(inTransit("DRAFT"));
    assertCommitmentMock.mockRejectedValue(
      new InventoryError("PRODUCT_STATUS_BLOCKED", "discontinued", 409),
    );

    const result = await shipTransfer(actor, "t1");
    expect(result).toMatchObject({ ok: false, code: "PRODUCT_STATUS_BLOCKED" });
    expect(assertCommitmentMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: "transfer", lock: "share" }),
    );
    expect(applyStockChangeMock).not.toHaveBeenCalled();
  });

  it("ship rejects stored fractional qty when current quantityMode is discrete", async () => {
    findUniqueTransfer.mockResolvedValue({
      ...inTransit("DRAFT"),
      lines: [
        {
          id: "tl1",
          skuId: "s1",
          quantityRequested: new Prisma.Decimal(1.5),
          quantityShipped: null,
        },
      ],
    });
    loadProductStateMock.mockResolvedValue(
      new Map([
        [
          "s1",
          {
            type: "stocked",
            status: "active",
            quantityMode: "discrete",
            unitLabel: null,
            name: "Item",
            code: "SKU-1",
          },
        ],
      ]),
    );

    const result = await shipTransfer(actor, "t1");
    expect(result).toMatchObject({ ok: false, code: "INVALID_QUANTITY" });
    expect(applyStockChangeMock).not.toHaveBeenCalled();
  });

  it("receive rejects shipped fractional qty when current quantityMode is discrete", async () => {
    findUniqueTransfer.mockResolvedValue({
      ...inTransit(),
      lines: [
        {
          id: "tl1",
          skuId: "s1",
          quantityRequested: new Prisma.Decimal(1.5),
          quantityShipped: new Prisma.Decimal(1.5),
        },
      ],
    });
    loadProductStateMock.mockResolvedValue(
      new Map([
        [
          "s1",
          {
            type: "stocked",
            status: "active",
            quantityMode: "discrete",
            unitLabel: null,
            name: "Item",
            code: "SKU-1",
          },
        ],
      ]),
    );

    const result = await receiveTransfer(actor, "t1");
    expect(result).toMatchObject({ ok: false, code: "INVALID_QUANTITY" });
    expect(applyStockChangeMock).not.toHaveBeenCalled();
  });

  it("cancel restock rejects shipped fractional qty when current quantityMode is discrete", async () => {
    findUniqueTransfer.mockResolvedValue({
      ...inTransit(),
      lines: [
        {
          id: "tl1",
          skuId: "s1",
          quantityRequested: new Prisma.Decimal(2.25),
          quantityShipped: new Prisma.Decimal(2.25),
        },
      ],
    });
    loadProductStateMock.mockResolvedValue(
      new Map([
        [
          "s1",
          {
            type: "stocked",
            status: "active",
            quantityMode: "discrete",
            unitLabel: null,
            name: "Item",
            code: "SKU-1",
          },
        ],
      ]),
    );

    const result = await cancelTransfer(actor, "t1", {});
    expect(result).toMatchObject({ ok: false, code: "INVALID_QUANTITY" });
    expect(applyStockChangeMock).not.toHaveBeenCalled();
  });

  it("receive completes an in-transit transfer after the product was discontinued (D-1)", async () => {
    findUniqueTransfer.mockResolvedValue(inTransit());
    loadProductStateMock.mockResolvedValue(
      new Map([
        [
          "s1",
          {
            type: "stocked",
            status: "discontinued",
            quantityMode: "discrete",
            unitLabel: null,
            name: "Item",
            code: "SKU-1",
          },
        ],
      ]),
    );
    updateTransfer.mockResolvedValue({});

    const result = await receiveTransfer(actor, "t1");
    expect(result).toMatchObject({ ok: true, status: "COMPLETED" });
    expect(assertCommitmentMock).not.toHaveBeenCalled();
  });

  it("cancel restocks the source after the product was archived (D-1)", async () => {
    findUniqueTransfer.mockResolvedValue(inTransit());
    loadProductStateMock.mockResolvedValue(
      new Map([
        [
          "s1",
          {
            type: "stocked",
            status: "archived",
            quantityMode: "discrete",
            unitLabel: null,
            name: "Item",
            code: "SKU-1",
          },
        ],
      ]),
    );
    updateTransfer.mockResolvedValue({});

    const result = await cancelTransfer(actor, "t1", {});
    expect(result).toMatchObject({ ok: true, status: "CANCELLED" });
    expect(assertCommitmentMock).not.toHaveBeenCalled();
    expect(applyStockChangeMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ movementType: "TRANSFER_IN", warehouseId: "w-main" }),
    );
  });

  it("denies foreign transfer cancel as not-found before status oracle", async () => {
    canInStoreMock.mockResolvedValue(false);
    findUniqueTransfer.mockResolvedValue({
      id: "t_b",
      status: "COMPLETED",
      fromWarehouseId: "w-b",
      toWarehouseId: "w-b2",
      notes: null,
      lines: [],
      fromWarehouse: {
        id: "w-b",
        storeId: "store_b",
        status: "active",
        name: "B",
      },
    });

    const result = await cancelTransfer(actor, "t_b", {});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(404);
      expect(result.code).toBe("TRANSFER_NOT_FOUND");
    }
  });
});
