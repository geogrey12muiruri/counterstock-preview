import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const {
  findUniqueWarehouse,
  findUniqueStore,
  findUniqueSku,
  findUniqueConfig,
  findUniqueCustomer,
  findUniqueOrder,
  findFirstMovement,
  createOrder,
  updateOrder,
  deleteManyLines,
  createManyLines,
  transaction,
  canInStoreMock,
  applyStockChangeMock,
  executeRaw,
  queryRaw,
  updateBalance,
  assertCommitmentMock,
  loadProductStateMock,
  createMovement,
} = vi.hoisted(() => ({
  createMovement: vi.fn(),
  assertCommitmentMock: vi.fn(),
  loadProductStateMock: vi.fn(),
  findUniqueWarehouse: vi.fn(),
  findUniqueStore: vi.fn(),
  findUniqueSku: vi.fn(),
  findUniqueConfig: vi.fn(),
  findUniqueCustomer: vi.fn(),
  findUniqueOrder: vi.fn(),
  findFirstMovement: vi.fn(),
  createOrder: vi.fn(),
  updateOrder: vi.fn(),
  deleteManyLines: vi.fn(),
  createManyLines: vi.fn(),
  transaction: vi.fn(),
  canInStoreMock: vi.fn(),
  applyStockChangeMock: vi.fn(),
  executeRaw: vi.fn(),
  queryRaw: vi.fn(),
  updateBalance: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    warehouse: { findUnique: findUniqueWarehouse },
    store: { findUnique: findUniqueStore },
    sku: { findUnique: findUniqueSku, findFirst: findUniqueSku },
    productStoreConfiguration: { findUnique: findUniqueConfig },
    customer: { findUnique: findUniqueCustomer },
    salesOrder: {
      create: createOrder,
      findUnique: findUniqueOrder,
      update: updateOrder,
    },
    salesOrderLine: {
      deleteMany: deleteManyLines,
      createMany: createManyLines,
    },
    stockMovement: { findFirst: findFirstMovement },
    inventoryBalance: { update: updateBalance },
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
  cancelOrder,
  confirmOrder,
  createOrder as createOrderCmd,
  fulfillOrder,
} from "@/server/orders/order-commands";

const actor = { id: "u1", role: "admin" as const };

const whMain = {
  id: "w-main",
  storeId: "st1",
  status: "active",
  name: "Main",
  store: { organizationId: "org1" },
};

function mockSkuOk() {
  findUniqueSku.mockResolvedValue({
    id: "s1",
    productId: "p1",
    product: {
      status: "active",
      type: "stocked",
      isSellable: true,
    },
  });
  findUniqueConfig.mockResolvedValue({ enabled: true, salesEnabled: true });
}

function balanceRow(onHand: number, reserved: number) {
  return [
    {
      id: "bal1",
      organizationId: "org1",
      quantityOnHand: new Prisma.Decimal(onHand),
      quantityReserved: new Prisma.Decimal(reserved),
    },
  ];
}

describe("order commands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canInStoreMock.mockResolvedValue(true);
    mockSkuOk();
    findUniqueWarehouse.mockResolvedValue(whMain);
    findUniqueStore.mockResolvedValue({ id: "st1", organizationId: "org1" });
    createOrder.mockResolvedValue({ id: "o1", status: "DRAFT" });
    applyStockChangeMock.mockResolvedValue({
      balanceId: "bal1",
      quantityBefore: 100,
      quantityAfter: 90,
      quantityDelta: -10,
      movementId: "m1",
    });
    executeRaw.mockResolvedValue(1);
    createMovement.mockResolvedValue({ id: "m-sale" });
    queryRaw.mockResolvedValue(balanceRow(100, 0));
    findFirstMovement.mockResolvedValue({ id: "open1" });
    updateBalance.mockResolvedValue({});
    assertCommitmentMock.mockResolvedValue(new Map([["s1", "stocked"]]));
    loadProductStateMock.mockResolvedValue(
      new Map([["s1", { type: "stocked", status: "active", quantityMode: "discrete", unitLabel: "pcs" , name: "Item", code: "SKU-1"}]]),
    );

    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const tx = {
        salesOrder: {
          create: createOrder,
          findUnique: findUniqueOrder,
          update: updateOrder,
        },
        salesOrderLine: {
          deleteMany: deleteManyLines,
          createMany: createManyLines,
        },
        stockMovement: { findFirst: findFirstMovement, create: createMovement },
        inventoryBalance: { update: updateBalance },
        $executeRaw: executeRaw,
        $queryRaw: queryRaw,
      };
      return fn(tx);
    });
  });

  it("creates a draft order without touching stock", async () => {
    const result = await createOrderCmd(actor, "st1", {
      warehouseId: "w-main",
      lines: [{ skuId: "s1", quantity: 5, unitPrice: 10 }],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.orderId).toBe("o1");
      expect(result.status).toBe("DRAFT");
    }
    expect(updateBalance).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
    expect(queryRaw).not.toHaveBeenCalled();
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: "org1",
          lines: {
            create: [expect.objectContaining({ organizationId: "org1", skuId: "s1" })],
          },
        }),
      }),
    );
  });

  it("confirms by reserving available stock", async () => {
    findUniqueOrder.mockResolvedValue({
      id: "o1",
      storeId: "st1",
      warehouseId: "w-main",
      status: "DRAFT",
      notes: null,
      lines: [
        {
          id: "l1",
          skuId: "s1",
          quantity: new Prisma.Decimal(10),
          unitPrice: new Prisma.Decimal(5),
        },
      ],
      store: { organizationId: "org1" },
      warehouse: whMain,
    });
    queryRaw.mockResolvedValue(balanceRow(100, 20));

    const result = await confirmOrder(actor, "o1");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.status).toBe("CONFIRMED");
    expect(updateBalance).toHaveBeenCalledWith({
      where: { id: "bal1" },
      data: { quantityReserved: new Prisma.Decimal(30) },
    });
    expect(applyStockChangeMock).not.toHaveBeenCalled();
  });

  it("rejects confirm when available is insufficient", async () => {
    findUniqueOrder.mockResolvedValue({
      id: "o1",
      storeId: "st1",
      warehouseId: "w-main",
      status: "DRAFT",
      notes: null,
      lines: [
        {
          id: "l1",
          skuId: "s1",
          quantity: new Prisma.Decimal(50),
          unitPrice: new Prisma.Decimal(5),
        },
      ],
      store: { organizationId: "org1" },
      warehouse: whMain,
    });
    queryRaw.mockResolvedValue(balanceRow(100, 60));

    const result = await confirmOrder(actor, "o1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("INSUFFICIENT_STOCK");
    expect(updateBalance).not.toHaveBeenCalled();
  });

  it("fulfils by consuming the reservation in one statement with a SALE movement", async () => {
    findUniqueOrder.mockResolvedValue({
      id: "o1",
      storeId: "st1",
      warehouseId: "w-main",
      status: "CONFIRMED",
      notes: null,
      lines: [
        {
          id: "l1",
          skuId: "s1",
          quantity: new Prisma.Decimal(10),
          unitPrice: new Prisma.Decimal(5),
        },
      ],
      store: { organizationId: "org1" },
      warehouse: whMain,
    });
    queryRaw.mockResolvedValue(balanceRow(100, 10));

    const result = await fulfillOrder(actor, "o1");
    expect(result).toMatchObject({ ok: true, status: "FULFILLED" });
    // On-hand and reserved change together; no separate decrement or release.
    expect(applyStockChangeMock).not.toHaveBeenCalled();
    expect(updateBalance).not.toHaveBeenCalled();
    const consumeSql = executeRaw.mock.calls
      .map((c) => (c[0] as TemplateStringsArray).join("?"))
      .find((sql) => sql.includes("UPDATE \"InventoryBalance\""));
    expect(consumeSql).toMatch(/"quantityOnHand" = "quantityOnHand" - \?/);
    expect(consumeSql).toMatch(/"quantityReserved" = "quantityReserved" - \?/);
    expect(createMovement).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          movementType: "SALE",
          quantityDelta: new Prisma.Decimal(-10),
          quantityBefore: new Prisma.Decimal(100),
          quantityAfter: new Prisma.Decimal(90),
          referenceType: "sales_order",
          referenceId: "o1",
        }),
      }),
    );
  });

  it("fulfil fails without writing when the reservation is short", async () => {
    findUniqueOrder.mockResolvedValue({
      id: "o1",
      storeId: "st1",
      warehouseId: "w-main",
      status: "CONFIRMED",
      notes: null,
      lines: [
        { id: "l1", skuId: "s1", quantity: new Prisma.Decimal(10), unitPrice: new Prisma.Decimal(5) },
      ],
      store: { organizationId: "org1" },
      warehouse: whMain,
    });
    queryRaw.mockResolvedValue(balanceRow(100, 4));

    const result = await fulfillOrder(actor, "o1");
    expect(result).toMatchObject({ ok: false, code: "INSUFFICIENT_RESERVED" });
    expect(createMovement).not.toHaveBeenCalled();
    expect(updateOrder).not.toHaveBeenCalled();
  });

  it("cancels confirmed by releasing reserved only", async () => {
    findUniqueOrder.mockResolvedValue({
      id: "o1",
      storeId: "st1",
      warehouseId: "w-main",
      status: "CONFIRMED",
      notes: null,
      lines: [
        {
          id: "l1",
          skuId: "s1",
          quantity: new Prisma.Decimal(10),
          unitPrice: new Prisma.Decimal(5),
        },
      ],
      store: { organizationId: "org1" },
      warehouse: whMain,
    });
    queryRaw.mockResolvedValue(balanceRow(100, 10));

    const result = await cancelOrder(actor, "o1", { reason: "buyer cancelled" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.status).toBe("CANCELLED");
    expect(applyStockChangeMock).not.toHaveBeenCalled();
    expect(updateBalance).toHaveBeenCalledWith({
      where: { id: "bal1" },
      data: { quantityReserved: new Prisma.Decimal(0) },
    });
  });

  it("cancels draft without touching reserved", async () => {
    findUniqueOrder.mockResolvedValue({
      id: "o1",
      storeId: "st1",
      warehouseId: "w-main",
      status: "DRAFT",
      notes: null,
      lines: [
        {
          id: "l1",
          skuId: "s1",
          quantity: new Prisma.Decimal(10),
          unitPrice: new Prisma.Decimal(5),
        },
      ],
      store: { organizationId: "org1" },
      warehouse: whMain,
    });

    const result = await cancelOrder(actor, "o1");
    expect(result.ok).toBe(true);
    expect(updateBalance).not.toHaveBeenCalled();
    expect(applyStockChangeMock).not.toHaveBeenCalled();
  });

  function orderWith(
    status: string,
    lines: Array<{ skuId: string; quantity: number }>,
  ) {
    return {
      id: "o1",
      storeId: "st1",
      warehouseId: "w-main",
      status,
      notes: null,
      lines: lines.map((l, i) => ({
        id: `l${i}`,
        skuId: l.skuId,
        quantity: new Prisma.Decimal(l.quantity),
        unitPrice: new Prisma.Decimal(5),
      })),
      store: { organizationId: "org1" },
      warehouse: whMain,
    };
  }

  it("create applies the sale commitment gate under the SKU share lock, in the insert transaction", async () => {
    let gateTx: unknown;
    assertCommitmentMock.mockImplementation(async (db: unknown) => {
      gateTx = db;
      return new Map([["s1", "stocked"]]);
    });
    await createOrderCmd(actor, "st1", {
      warehouseId: "w-main",
      lines: [{ skuId: "s1", quantity: 5, unitPrice: 10 }],
    });
    expect(assertCommitmentMock).toHaveBeenCalledWith(expect.anything(), {
      organizationId: "org1",
      storeId: "st1",
      skuIds: ["s1"],
      operation: "sale",
      lock: "share",
    });
    // The interactive transaction client, not the global client.
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(gateTx).not.toHaveProperty("$transaction");
    expect(createOrder).toHaveBeenCalledTimes(1);
  });

  it("create inserts nothing when the gate fails", async () => {
    const { InventoryError } = await import("@/server/inventory/inventory-errors");
    assertCommitmentMock.mockRejectedValue(
      new InventoryError("PRODUCT_STATUS_BLOCKED", "discontinued", 409),
    );
    const result = await createOrderCmd(actor, "st1", {
      warehouseId: "w-main",
      lines: [{ skuId: "s1", quantity: 5, unitPrice: 10 }],
    });
    expect(result).toMatchObject({ ok: false, code: "PRODUCT_STATUS_BLOCKED" });
    expect(createOrder).not.toHaveBeenCalled();
  });

  it("confirm is the authoritative sale gate (share lock) and blocks on failure", async () => {
    const { InventoryError } = await import("@/server/inventory/inventory-errors");
    findUniqueOrder.mockResolvedValue(orderWith("DRAFT", [{ skuId: "s1", quantity: 1 }]));
    assertCommitmentMock.mockRejectedValue(
      new InventoryError("PRODUCT_STATUS_BLOCKED", "discontinued", 409),
    );

    const result = await confirmOrder(actor, "o1");
    expect(result).toMatchObject({ ok: false, status: 409, code: "PRODUCT_STATUS_BLOCKED" });
    expect(assertCommitmentMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ operation: "sale", lock: "share" }),
    );
    expect(updateBalance).not.toHaveBeenCalled();
    expect(updateOrder).not.toHaveBeenCalled();
  });

  it("confirm skips opening and reservation for non-stocked lines (D-2)", async () => {
    findUniqueOrder.mockResolvedValue(
      orderWith("DRAFT", [
        { skuId: "s1", quantity: 2 },
        { skuId: "svc", quantity: 3 },
      ]),
    );
    assertCommitmentMock.mockResolvedValue(
      new Map([
        ["s1", "stocked"],
        ["svc", "non_stocked"],
      ]),
    );
    queryRaw.mockResolvedValue(balanceRow(100, 0));

    const result = await confirmOrder(actor, "o1");
    expect(result.ok).toBe(true);
    expect(findFirstMovement).toHaveBeenCalledTimes(1);
    expect(findFirstMovement).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ skuId: "s1" }) }),
    );
    expect(updateBalance).toHaveBeenCalledTimes(1);
  });

  it("fulfil does not re-apply the commitment gate: discontinued product fulfils (D-1)", async () => {
    findUniqueOrder.mockResolvedValue(orderWith("CONFIRMED", [{ skuId: "s1", quantity: 10 }]));
    loadProductStateMock.mockResolvedValue(
      new Map([["s1", { type: "stocked", status: "discontinued", quantityMode: "discrete", unitLabel: "pcs" , name: "Item", code: "SKU-1"}]]),
    );
    queryRaw.mockResolvedValue(balanceRow(90, 10));

    const result = await fulfillOrder(actor, "o1");
    expect(result.ok).toBe(true);
    expect(assertCommitmentMock).not.toHaveBeenCalled();
    expect(createMovement).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          movementType: "SALE",
          quantityDelta: new Prisma.Decimal(-10),
        }),
      }),
    );
  });

  it("fulfil posts no movement for non-stocked lines", async () => {
    findUniqueOrder.mockResolvedValue(orderWith("CONFIRMED", [{ skuId: "svc", quantity: 1 }]));
    loadProductStateMock.mockResolvedValue(
      new Map([["svc", { type: "non_stocked", status: "active", quantityMode: "discrete", unitLabel: "pcs" , name: "Item", code: "SKU-1"}]]),
    );

    const result = await fulfillOrder(actor, "o1");
    expect(result).toMatchObject({ ok: true, status: "FULFILLED" });
    expect(applyStockChangeMock).not.toHaveBeenCalled();
    expect(updateBalance).not.toHaveBeenCalled();
  });

  it("cancel of a confirmed order releases only stocked lines", async () => {
    findUniqueOrder.mockResolvedValue(
      orderWith("CONFIRMED", [
        { skuId: "s1", quantity: 4 },
        { skuId: "svc", quantity: 1 },
      ]),
    );
    loadProductStateMock.mockResolvedValue(
      new Map([
        ["s1", { type: "stocked", status: "archived", quantityMode: "discrete", unitLabel: "pcs" , name: "Item", code: "SKU-1"}],
        ["svc", { type: "non_stocked", status: "active", quantityMode: "discrete", unitLabel: "pcs" , name: "Item", code: "SKU-1"}],
      ]),
    );
    queryRaw.mockResolvedValue(balanceRow(10, 4));

    const result = await cancelOrder(actor, "o1");
    expect(result.ok).toBe(true);
    expect(assertCommitmentMock).not.toHaveBeenCalled();
    expect(updateBalance).toHaveBeenCalledTimes(1);
    expect(updateBalance).toHaveBeenCalledWith({
      where: { id: "bal1" },
      data: { quantityReserved: new Prisma.Decimal(0) },
    });
  });

  it("denies foreign order cancel as not-found before status oracle", async () => {
    canInStoreMock.mockResolvedValue(false);
    findUniqueOrder.mockResolvedValue({
      id: "o_b",
      storeId: "store_b",
      warehouseId: "w-b",
      status: "FULFILLED",
      notes: null,
      lines: [],
      warehouse: {
        id: "w-b",
        storeId: "store_b",
        status: "active",
        name: "B",
      },
    });

    const result = await cancelOrder(actor, "o_b");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(404);
      expect(result.code).toBe("ORDER_NOT_FOUND");
    }
  });

  describe("POS channel lifecycle protection", () => {
    const posOrder = {
      id: "pos1",
      storeId: "st1",
      warehouseId: "w-main",
      channel: "POS" as const,
      status: "FULFILLED",
      notes: null,
      lines: [
        {
          id: "l1",
          skuId: "s1",
          quantity: new Prisma.Decimal(1),
          unitPrice: new Prisma.Decimal(10),
        },
      ],
      store: { organizationId: "org1" },
      warehouse: whMain,
    };

    it("rejects confirm for POS channel", async () => {
      findUniqueOrder.mockResolvedValue({ ...posOrder, status: "DRAFT" });
      const result = await confirmOrder(actor, "pos1");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("ORDER_INVALID_STATUS");
        expect(result.error).toMatch(/POS till sales/i);
      }
      expect(updateBalance).not.toHaveBeenCalled();
    });

    it("rejects fulfill for POS channel", async () => {
      findUniqueOrder.mockResolvedValue({ ...posOrder, status: "CONFIRMED" });
      const result = await fulfillOrder(actor, "pos1");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("ORDER_INVALID_STATUS");
        expect(result.error).toMatch(/POS till sales/i);
      }
      expect(executeRaw).not.toHaveBeenCalled();
    });

    it("rejects cancel for POS channel", async () => {
      findUniqueOrder.mockResolvedValue({ ...posOrder, status: "DRAFT" });
      const result = await cancelOrder(actor, "pos1");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("ORDER_INVALID_STATUS");
        expect(result.error).toMatch(/POS till sales/i);
      }
      expect(updateOrder).not.toHaveBeenCalled();
    });
  });
});
