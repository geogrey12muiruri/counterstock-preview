import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const {
  findUniqueWarehouse,
  findUniqueSupplier,
  findUniqueStore,
  findUniqueSku,
  findUniqueConfig,
  createPo,
  findUniquePo,
  updatePo,
  deleteManyLines,
  createManyLines,
  createReceipt,
  findUniquePoAfter,
  canInStoreMock,
  receiveStockInTxMock,
  assertCommitmentMock,
  loadProductStateMock,
} = vi.hoisted(() => ({
  assertCommitmentMock: vi.fn(),
  loadProductStateMock: vi.fn(),
  findUniqueWarehouse: vi.fn(),
  findUniqueSupplier: vi.fn(),
  findUniqueStore: vi.fn(),
  findUniqueSku: vi.fn(),
  findUniqueConfig: vi.fn(),
  createPo: vi.fn(),
  findUniquePo: vi.fn(),
  updatePo: vi.fn(),
  deleteManyLines: vi.fn(),
  createManyLines: vi.fn(),
  createReceipt: vi.fn(),
  findUniquePoAfter: vi.fn(),
  canInStoreMock: vi.fn(),
  receiveStockInTxMock: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    warehouse: { findUnique: findUniqueWarehouse },
    supplier: { findUnique: findUniqueSupplier },
    store: { findUnique: findUniqueStore },
    sku: { findUnique: findUniqueSku, findFirst: findUniqueSku },
    productStoreConfiguration: { findUnique: findUniqueConfig },
    purchaseOrder: {
      create: createPo,
      findUnique: findUniquePo,
      update: updatePo,
    },
    purchaseOrderLine: {
      deleteMany: deleteManyLines,
      createMany: createManyLines,
    },
    purchaseReceipt: { create: createReceipt },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        purchaseOrder: {
          create: createPo,
          findUnique: findUniquePo,
          update: updatePo,
        },
        purchaseOrderLine: {
          deleteMany: deleteManyLines,
          createMany: createManyLines,
        },
        purchaseReceipt: { create: createReceipt },
        $queryRaw: vi.fn(async () => []),
      };
      return fn(tx);
    }),
  },
}));

vi.mock("@/server/tenancy/store-access", () => ({
  canInStore: canInStoreMock,
}));

vi.mock("@/server/inventory/inventory-commands", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/inventory/inventory-commands")>();
  return {
    ...actual,
    receiveStockInTx: receiveStockInTxMock,
  };
});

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
  cancelPurchaseOrder,
  createPurchaseOrder,
  orderPurchaseOrder,
  receivePurchaseOrder,
} from "@/server/purchasing/purchase-order-commands";

const operator = { id: "op1", role: "user" };

function activeSku() {
  return {
    id: "sku1",
    productId: "p1",
    product: {
      status: "active" as const,
      type: "stocked" as const,
      isPurchasable: true,
    },
  };
}

describe("purchase order commands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canInStoreMock.mockResolvedValue(true);
    findUniqueWarehouse.mockResolvedValue({
      id: "w1",
      storeId: "st1",
      status: "active",
      name: "Main",
      store: { organizationId: "org1" },
    });
    findUniqueSupplier.mockResolvedValue({
      id: "sup1",
      storeId: "st1",
      status: "active",
    });
    findUniqueSku.mockResolvedValue(activeSku());
    findUniqueStore.mockResolvedValue({ id: "st1", organizationId: "org1" });
    findUniqueConfig.mockResolvedValue({
      enabled: true,
      purchasingEnabled: true,
    });
    createPo.mockResolvedValue({ id: "po1", status: "DRAFT" });
    receiveStockInTxMock.mockResolvedValue({
      balanceId: "b1",
      quantityBefore: 10,
      quantityAfter: 15,
      quantityDelta: 5,
      movementId: "m1",
    });
    assertCommitmentMock.mockResolvedValue(new Map([["sku1", "stocked"]]));
    loadProductStateMock.mockResolvedValue(
      new Map([
        [
          "sku1",
          {
            type: "stocked",
            status: "active",
            quantityMode: "discrete",
            unitLabel: null,
          },
        ],
      ]),
    );
  });

  it("creates a draft without mutating inventory", async () => {
    const result = await createPurchaseOrder(operator, "st1", {
      supplierId: "sup1",
      warehouseId: "w1",
      lines: [{ skuId: "sku1", quantityOrdered: 10, unitCost: 50 }],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.status).toBe("DRAFT");
    expect(receiveStockInTxMock).not.toHaveBeenCalled();
    expect(createPo).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: "org1",
          lines: {
            create: [expect.objectContaining({ organizationId: "org1", skuId: "sku1" })],
          },
        }),
      }),
    );
  });

  it("rejects fractional ordered qty for discrete products", async () => {
    const result = await createPurchaseOrder(operator, "st1", {
      supplierId: "sup1",
      warehouseId: "w1",
      lines: [{ skuId: "sku1", quantityOrdered: 1.5, unitCost: 50 }],
    });
    expect(result).toMatchObject({ ok: false, code: "INVALID_QUANTITY" });
    expect(createPo).not.toHaveBeenCalled();
  });

  it("rejects archived suppliers on new POs", async () => {
    findUniqueSupplier.mockResolvedValue({
      id: "sup1",
      storeId: "st1",
      status: "archived",
    });
    const result = await createPurchaseOrder(operator, "st1", {
      supplierId: "sup1",
      warehouseId: "w1",
      lines: [{ skuId: "sku1", quantityOrdered: 1, unitCost: 1 }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("SUPPLIER_INACTIVE");
  });

  it("create applies the purchase commitment gate and propagates its failure", async () => {
    const { InventoryError } = await import("@/server/inventory/inventory-errors");
    assertCommitmentMock.mockRejectedValue(
      new InventoryError("NOT_PURCHASABLE", "not purchasable", 409),
    );
    const result = await createPurchaseOrder(operator, "st1", {
      supplierId: "sup1",
      warehouseId: "w1",
      lines: [{ skuId: "sku1", quantityOrdered: 1, unitCost: 1 }],
    });
    expect(result).toMatchObject({ ok: false, status: 409, code: "NOT_PURCHASABLE" });
    expect(assertCommitmentMock).toHaveBeenCalledWith(expect.anything(), {
      organizationId: "org1",
      storeId: "st1",
      skuIds: ["sku1"],
      operation: "purchase",
      lock: "share",
    });
    expect(createPo).not.toHaveBeenCalled();
  });

  it("order (DRAFT→ORDERED) is the authoritative purchase gate with a share lock", async () => {
    const { InventoryError } = await import("@/server/inventory/inventory-errors");
    findUniquePo.mockResolvedValue({
      id: "po1",
      status: "DRAFT",
      storeId: "st1",
      lines: [{ id: "pol1", skuId: "sku1" }],
      store: { organizationId: "org1" },
      warehouse: { status: "active", name: "Main" },
    });
    assertCommitmentMock.mockRejectedValue(
      new InventoryError("PRODUCT_STATUS_BLOCKED", "discontinued", 409),
    );
    const result = await orderPurchaseOrder(operator, "po1");
    expect(result).toMatchObject({ ok: false, code: "PRODUCT_STATUS_BLOCKED" });
    expect(assertCommitmentMock).toHaveBeenCalledWith(expect.anything(), {
      organizationId: "org1",
      storeId: "st1",
      skuIds: ["sku1"],
      operation: "purchase",
      lock: "share",
    });
    expect(updatePo).not.toHaveBeenCalled();
  });

  it("receive records a non-stocked line without a stock movement (D-2) and skips the commitment gate (D-1)", async () => {
    findUniquePo
      .mockResolvedValueOnce({
        id: "po1",
        status: "ORDERED",
        storeId: "st1",
        warehouseId: "w1",
        store: { organizationId: "org1" },
        warehouse: { id: "w1", storeId: "st1", status: "active", name: "Main" },
        lines: [
          {
            id: "pol1",
            skuId: "sku1",
            quantityOrdered: new Prisma.Decimal(5),
            unitCost: new Prisma.Decimal(1),
          },
          {
            id: "pol2",
            skuId: "svc",
            quantityOrdered: new Prisma.Decimal(2),
            unitCost: new Prisma.Decimal(1),
          },
        ],
        receipts: [],
      })
      .mockResolvedValueOnce({ status: "RECEIVED" });
    loadProductStateMock.mockResolvedValue(
      new Map([
        [
          "sku1",
          {
            type: "stocked",
            status: "discontinued",
            quantityMode: "discrete",
            unitLabel: null,
            name: "Item",
            code: "SKU-1",
          },
        ],
        [
          "svc",
          {
            type: "non_stocked",
            status: "active",
            quantityMode: "discrete",
            unitLabel: null,
            name: "Item",
            code: "SKU-1",
          },
        ],
      ]),
    );
    createReceipt.mockResolvedValue({ id: "rcpt1" });

    const result = await receivePurchaseOrder(operator, "po1", {
      lines: [
        { purchaseOrderLineId: "pol1", quantityReceived: 5 },
        { purchaseOrderLineId: "pol2", quantityReceived: 2 },
      ],
    });
    expect(result.ok).toBe(true);
    expect(assertCommitmentMock).not.toHaveBeenCalled();
    expect(createReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lines: {
            create: [
              expect.objectContaining({ purchaseOrderLineId: "pol1" }),
              expect.objectContaining({ purchaseOrderLineId: "pol2" }),
            ],
          },
        }),
      }),
    );
    expect(receiveStockInTxMock).toHaveBeenCalledTimes(1);
    expect(receiveStockInTxMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ skuId: "sku1", quantity: 5 }),
    );
    expect(updatePo).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "RECEIVED" } }),
    );
  });

  it("orders a draft without stock mutation", async () => {
    findUniquePo.mockResolvedValue({
      id: "po1",
      status: "DRAFT",
      storeId: "st1",
      lines: [{ id: "pol1", skuId: "sku1" }],
      store: { organizationId: "org1" },
      warehouse: { status: "active", name: "Main" },
    });
    const result = await orderPurchaseOrder(operator, "po1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.status).toBe("ORDERED");
    expect(receiveStockInTxMock).not.toHaveBeenCalled();
    expect(updatePo).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "ORDERED" }),
      }),
    );
  });

  it("receives partially and stamps purchase_receipt reference", async () => {
    findUniquePo.mockResolvedValue({
      id: "po1",
      status: "ORDERED",
      storeId: "st1",
      warehouseId: "w1",
      store: { organizationId: "org1" },
      warehouse: {
        id: "w1",
        storeId: "st1",
        status: "active",
        name: "Main",
      },
      lines: [
        {
          id: "pol1",
          skuId: "sku1",
          quantityOrdered: new Prisma.Decimal(100),
          unitCost: new Prisma.Decimal(10),
        },
      ],
      receipts: [],
    });
    createReceipt.mockResolvedValue({ id: "rcpt1" });
    findUniquePoAfter.mockResolvedValue({ status: "PARTIALLY_RECEIVED" });
    // After txn, get status
    findUniquePo
      .mockResolvedValueOnce({
        id: "po1",
        status: "ORDERED",
        storeId: "st1",
        warehouseId: "w1",
        store: { organizationId: "org1" },
        warehouse: {
          id: "w1",
          storeId: "st1",
          status: "active",
          name: "Main",
        },
        lines: [
          {
            id: "pol1",
            skuId: "sku1",
            quantityOrdered: new Prisma.Decimal(100),
            unitCost: new Prisma.Decimal(10),
          },
        ],
        receipts: [],
      })
      .mockResolvedValueOnce({ status: "PARTIALLY_RECEIVED" });

    // Fix mock: first call inside txn, second after
    const result = await receivePurchaseOrder(operator, "po1", {
      lines: [{ purchaseOrderLineId: "pol1", quantityReceived: 40 }],
    });
    expect(result.ok).toBe(true);
    expect(receiveStockInTxMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        quantity: 40,
        referenceType: "purchase_receipt",
        referenceId: "rcpt1",
      }),
    );
    expect(updatePo).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: "PARTIALLY_RECEIVED" },
      }),
    );
  });

  it("rejects over-receiving", async () => {
    findUniquePo.mockResolvedValue({
      id: "po1",
      status: "ORDERED",
      storeId: "st1",
      warehouseId: "w1",
      store: { organizationId: "org1" },
      warehouse: {
        id: "w1",
        storeId: "st1",
        status: "active",
        name: "Main",
      },
      lines: [
        {
          id: "pol1",
          skuId: "sku1",
          quantityOrdered: new Prisma.Decimal(10),
          unitCost: new Prisma.Decimal(1),
        },
      ],
      receipts: [],
    });

    const result = await receivePurchaseOrder(operator, "po1", {
      lines: [{ purchaseOrderLineId: "pol1", quantityReceived: 11 }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("OVER_RECEIVE");
    expect(receiveStockInTxMock).not.toHaveBeenCalled();
  });

  it("requires stock.write for receive", async () => {
    canInStoreMock.mockImplementation(
      async (_u: unknown, perm: string) => perm !== "stock.write",
    );
    findUniquePo.mockResolvedValue({
      id: "po1",
      status: "ORDERED",
      storeId: "st1",
      warehouseId: "w1",
      store: { organizationId: "org1" },
      warehouse: {
        id: "w1",
        storeId: "st1",
        status: "active",
        name: "Main",
      },
      lines: [
        {
          id: "pol1",
          skuId: "sku1",
          quantityOrdered: new Prisma.Decimal(10),
          unitCost: new Prisma.Decimal(1),
        },
      ],
      receipts: [],
    });

    const result = await receivePurchaseOrder(operator, "po1", {
      lines: [{ purchaseOrderLineId: "pol1", quantityReceived: 1 }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
  });

  it("cancels after partial without reversing stock", async () => {
    findUniquePo.mockResolvedValue({
      id: "po1",
      status: "PARTIALLY_RECEIVED",
      storeId: "st1",
    });
    const result = await cancelPurchaseOrder(operator, "po1", {});
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.status).toBe("CANCELLED");
    expect(receiveStockInTxMock).not.toHaveBeenCalled();
    expect(updatePo).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "CANCELLED" }),
      }),
    );
  });

  it("denies foreign PO cancel as not-found before status oracle", async () => {
    canInStoreMock.mockResolvedValue(false);
    findUniquePo.mockResolvedValue({
      id: "po_b",
      status: "RECEIVED",
      storeId: "store_b",
    });
    const result = await cancelPurchaseOrder(operator, "po_b", {});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(404);
      expect(result.code).toBe("PO_NOT_FOUND");
    }
  });
});
