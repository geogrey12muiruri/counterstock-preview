import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const {
  findUniqueWarehouse,
  findFirstWarehouse,
  findUniqueCustomer,
  findFirstOrder,
  findFirstOrThrowOrder,
  findFirstMovement,
  createOrder,
  updateBalance,
  createMovement,
  findUniquePrice,
  transaction,
  canInStoreMock,
  executeRaw,
  queryRaw,
  assertCommitmentMock,
  loadProductStateMock,
} = vi.hoisted(() => ({
  findUniqueWarehouse: vi.fn(),
  findFirstWarehouse: vi.fn(),
  findUniqueCustomer: vi.fn(),
  findFirstOrder: vi.fn(),
  findFirstOrThrowOrder: vi.fn(),
  findFirstMovement: vi.fn(),
  createOrder: vi.fn(),
  updateBalance: vi.fn(),
  createMovement: vi.fn(),
  findUniquePrice: vi.fn(),
  transaction: vi.fn(),
  canInStoreMock: vi.fn(),
  executeRaw: vi.fn(),
  queryRaw: vi.fn(),
  assertCommitmentMock: vi.fn(),
  loadProductStateMock: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    warehouse: {
      findUnique: findUniqueWarehouse,
      findFirst: findFirstWarehouse,
    },
    customer: { findUnique: findUniqueCustomer },
    salesOrder: {
      create: createOrder,
      findFirst: findFirstOrder,
      findFirstOrThrow: findFirstOrThrowOrder,
    },
    storeSkuSellPrice: { findUnique: findUniquePrice },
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

vi.mock("@/server/catalogue/commitment-eligibility", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server/catalogue/commitment-eligibility")>();
  return {
    ...actual,
    assertCommitmentAllowed: assertCommitmentMock,
    loadSkuProductState: loadProductStateMock,
  };
});

import { completePosSale } from "@/server/pos/pos-checkout";
import { hashPosCheckoutPayload } from "@/server/pos/pos-idempotency";
import { assertPosDiscountAllowed } from "@/server/pos/pos-discount-policy";
import { InventoryError } from "@/server/inventory/inventory-errors";

const actor = { id: "u1", role: "admin" as const };

const whMain = {
  id: "w-main",
  storeId: "st1",
  status: "active",
  name: "Main",
  store: { organizationId: "org1" },
};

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

function storedSale(overrides: Record<string, unknown> = {}) {
  return {
    id: "o-pos-1",
    receiptNumber: "POS-20261030-0001",
    discountAmount: new Prisma.Decimal(0),
    amountTendered: new Prisma.Decimal(50),
    changeDue: new Prisma.Decimal(0),
    paymentMethod: "CASH",
    paymentReference: null,
    customerId: null,
    fulfilledAt: new Date("2026-10-30T12:00:00.000Z"),
    idempotencyPayloadHash: "hash",
    customer: null,
    lines: [
      {
        skuId: "s1",
        quantity: new Prisma.Decimal(2),
        unitPrice: new Prisma.Decimal(25),
        sku: {
          code: "SKU1",
          product: { name: "Widget", unitLabel: "pcs" },
        },
      },
    ],
    ...overrides,
  };
}

const baseInput = {
  warehouseId: "w-main",
  lines: [{ skuId: "s1", quantity: 2 }],
  paymentMethod: "CASH" as const,
  amountTendered: 50,
  discountAmount: 0,
  idempotencyKey: "key-cash-1",
};

describe("assertPosDiscountAllowed", () => {
  it("rejects discount above subtotal", () => {
    expect(() => assertPosDiscountAllowed(10, 5)).toThrow(InventoryError);
  });

  it("allows full discount (BD-1 unresolved — integrity only)", () => {
    expect(() => assertPosDiscountAllowed(25, 25)).not.toThrow();
  });
});

describe("completePosSale", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canInStoreMock.mockResolvedValue(true);
    findUniqueWarehouse.mockResolvedValue(whMain);
    findFirstWarehouse.mockResolvedValue(whMain);
    findUniquePrice.mockResolvedValue({
      unitPrice: new Prisma.Decimal(25),
      storeId: "st1",
      skuId: "s1",
    });
    // Default: no prior idempotent sale outside txn.
    findFirstOrder.mockResolvedValue(null);
    findFirstMovement.mockResolvedValue({ id: "open1" });
    executeRaw.mockResolvedValue(1);
    createMovement.mockResolvedValue({ id: "m-sale" });
    assertCommitmentMock.mockResolvedValue(new Map([["s1", "stocked"]]));
    loadProductStateMock.mockResolvedValue(
      new Map([
        [
          "s1",
          {
            type: "stocked",
            status: "active",
            quantityMode: "discrete",
            unitLabel: "pcs",
            name: "Item",
            code: "SKU-1",
          },
        ],
      ]),
    );

    const onHand = 100;
    let reserved = 0;
    queryRaw.mockImplementation(async (strings: TemplateStringsArray | string) => {
      const sql = String(strings);
      if (sql.includes('SELECT id FROM "Store"')) {
        return [{ id: "st1" }];
      }
      if (sql.includes('FROM "InventoryBalance"')) {
        return balanceRow(onHand, reserved);
      }
      return [];
    });
    updateBalance.mockImplementation(
      async (args: { data: { quantityReserved: Prisma.Decimal } }) => {
        reserved = Number(args.data.quantityReserved);
        return {};
      },
    );

    createOrder.mockImplementation(
      async (args: {
        data: {
          lines: {
            create: Array<{ skuId: string; quantity: Prisma.Decimal }>;
          };
          idempotencyKey?: string;
          idempotencyPayloadHash?: string;
          amountTendered: Prisma.Decimal;
          changeDue: Prisma.Decimal;
          discountAmount: Prisma.Decimal;
          paymentMethod: string;
          paymentReference?: string | null;
          customerId?: string | null;
        };
      }) => {
        const sale = storedSale({
          idempotencyPayloadHash: args.data.idempotencyPayloadHash,
          amountTendered: args.data.amountTendered,
          changeDue: args.data.changeDue,
          discountAmount: args.data.discountAmount,
          paymentMethod: args.data.paymentMethod,
          paymentReference: args.data.paymentReference ?? null,
          customerId: args.data.customerId ?? null,
          lines: args.data.lines.create.map((l) => ({
            skuId: l.skuId,
            quantity: l.quantity,
            unitPrice: new Prisma.Decimal(25),
            sku: {
          code: "SKU1",
          product: { name: "Widget", unitLabel: "pcs" },
        },
          })),
        });
        findFirstOrThrowOrder.mockResolvedValue(sale);
        return {
          id: "o-pos-1",
          lines: args.data.lines.create.map((l) => ({
            skuId: l.skuId,
            quantity: l.quantity,
          })),
        };
      },
    );

    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const tx = {
        warehouse: {
          findUnique: findUniqueWarehouse,
          findFirst: findFirstWarehouse,
        },
        customer: { findUnique: findUniqueCustomer },
        salesOrder: {
          create: createOrder,
          findFirst: findFirstOrder,
          findFirstOrThrow: findFirstOrThrowOrder,
        },
        storeSkuSellPrice: { findUnique: findUniquePrice },
        stockMovement: { findFirst: findFirstMovement, create: createMovement },
        inventoryBalance: { update: updateBalance },
        $executeRaw: executeRaw,
        $queryRaw: queryRaw,
      };
      return fn(tx);
    });
  });

  it("completes a cash sale with change using store sell price", async () => {
    const result = await completePosSale(actor, "st1", {
      ...baseInput,
      amountTendered: 100,
      idempotencyKey: "key-cash-change",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.status).toBe("FULFILLED");
    expect(result.orderId).toBe("o-pos-1");
    expect(result.subtotal).toBe(50);
    expect(result.grandTotal).toBe(50);
    expect(result.amountTendered).toBe(100);
    expect(result.changeDue).toBe(50);
    expect(result.receiptNumber).toMatch(/^POS-/);
    expect(result.replayed).toBe(false);
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          channel: "POS",
          status: "FULFILLED",
          paymentMethod: "CASH",
          idempotencyKey: "key-cash-change",
        }),
      }),
    );
    expect(updateBalance).toHaveBeenCalled();
    expect(createMovement).toHaveBeenCalled();
  });

  it("completes mobile money and card checkouts", async () => {
    const mm = await completePosSale(actor, "st1", {
      ...baseInput,
      paymentMethod: "MOBILE_MONEY",
      paymentReference: "QH123",
      amountTendered: undefined,
      idempotencyKey: "key-mm",
    });
    expect(mm.ok).toBe(true);
    if (mm.ok) {
      expect(mm.paymentMethod).toBe("MOBILE_MONEY");
      expect(mm.amountTendered).toBe(50);
      expect(mm.changeDue).toBe(0);
    }

    const card = await completePosSale(actor, "st1", {
      ...baseInput,
      paymentMethod: "CARD",
      amountTendered: undefined,
      idempotencyKey: "key-card",
    });
    expect(card.ok).toBe(true);
    if (card.ok) {
      expect(card.paymentMethod).toBe("CARD");
      expect(card.changeDue).toBe(0);
    }
  });

  it("rejects non-cash over-tender instead of producing changeDue", async () => {
    const mm = await completePosSale(actor, "st1", {
      ...baseInput,
      paymentMethod: "MOBILE_MONEY",
      paymentReference: "QH999",
      amountTendered: 80,
      idempotencyKey: "key-mm-over",
    });
    expect(mm.ok).toBe(false);
    if (!mm.ok) expect(mm.code).toBe("PAYMENT_INVALID");

    const card = await completePosSale(actor, "st1", {
      ...baseInput,
      paymentMethod: "CARD",
      amountTendered: 80,
      idempotencyKey: "key-card-over",
    });
    expect(card.ok).toBe(false);
    if (!card.ok) expect(card.code).toBe("PAYMENT_INVALID");
  });

  it("ignores any attempt to undercharge via omitted client unitPrice (server store price only)", async () => {
    // Store price is 25; client cannot send unitPrice in schema — charge uses 25.
    const result = await completePosSale(actor, "st1", {
      ...baseInput,
      idempotencyKey: "key-price-auth",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.subtotal).toBe(50);
    expect(findUniquePrice).toHaveBeenCalled();
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lines: {
            create: [
              expect.objectContaining({
                unitPrice: new Prisma.Decimal(25),
              }),
            ],
          },
        }),
      }),
    );
  });

  it("rejects when store sell price is missing", async () => {
    findUniquePrice.mockResolvedValue(null);
    const result = await completePosSale(actor, "st1", {
      ...baseInput,
      idempotencyKey: "key-no-price",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("PRICE_REQUIRED");
    expect(createOrder).not.toHaveBeenCalled();
  });

  it("rejects empty cart", async () => {
    const result = await completePosSale(actor, "st1", {
      warehouseId: "w-main",
      lines: [],
      paymentMethod: "CASH",
      amountTendered: 0,
      discountAmount: 0,
      idempotencyKey: "key-empty",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("ORDER_EMPTY");
  });

  it("rejects cash when tendered is below total", async () => {
    const result = await completePosSale(actor, "st1", {
      ...baseInput,
      amountTendered: 10,
      idempotencyKey: "key-under",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("PAYMENT_INVALID");
  });

  it("rejects when available stock is insufficient and creates no sale", async () => {
    queryRaw.mockImplementation(async (strings: TemplateStringsArray | string) => {
      const sql = String(strings);
      if (sql.includes('SELECT id FROM "Store"')) return [{ id: "st1" }];
      if (sql.includes('FROM "InventoryBalance"')) return balanceRow(1, 0);
      return [];
    });
    const result = await completePosSale(actor, "st1", {
      ...baseInput,
      lines: [{ skuId: "s1", quantity: 5 }],
      amountTendered: 125,
      idempotencyKey: "key-stock",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("INSUFFICIENT_STOCK");
  });

  it("applies discount before payment settlement", async () => {
    const result = await completePosSale(actor, "st1", {
      ...baseInput,
      amountTendered: 30,
      discountAmount: 20,
      idempotencyKey: "key-disc",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.subtotal).toBe(50);
    expect(result.discountAmount).toBe(20);
    expect(result.grandTotal).toBe(30);
  });

  it("rejects discount greater than subtotal", async () => {
    const result = await completePosSale(actor, "st1", {
      ...baseInput,
      discountAmount: 999,
      amountTendered: 0,
      idempotencyKey: "key-disc-bad",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("PAYMENT_INVALID");
  });

  it("completes zero-total checkout when discount equals subtotal", async () => {
    const result = await completePosSale(actor, "st1", {
      ...baseInput,
      discountAmount: 50,
      amountTendered: 0,
      idempotencyKey: "key-zero",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.grandTotal).toBe(0);
    expect(result.amountTendered).toBe(0);
    expect(createMovement).toHaveBeenCalled();
  });

  it("associates a valid store customer", async () => {
    findUniqueCustomer.mockResolvedValue({
      id: "c1",
      storeId: "st1",
      status: "active",
    });
    createOrder.mockImplementation(async (args: { data: { customerId?: string | null } }) => {
      const sale = storedSale({
        customerId: args.data.customerId,
        customer: { name: "Ada" },
        idempotencyPayloadHash: hashPosCheckoutPayload({
          ...baseInput,
          customerId: "c1",
          idempotencyKey: "key-cust",
        }),
      });
      findFirstOrThrowOrder.mockResolvedValue(sale);
      return {
        id: "o-pos-1",
        lines: [{ skuId: "s1", quantity: new Prisma.Decimal(2) }],
      };
    });

    const result = await completePosSale(actor, "st1", {
      ...baseInput,
      customerId: "c1",
      idempotencyKey: "key-cust",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.customerId).toBe("c1");
  });

  it("rejects inactive and cross-store customers", async () => {
    findUniqueCustomer.mockResolvedValue({
      id: "c1",
      storeId: "st1",
      status: "archived",
    });
    let result = await completePosSale(actor, "st1", {
      ...baseInput,
      customerId: "c1",
      idempotencyKey: "key-cust-inactive",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("CUSTOMER_INACTIVE");

    findUniqueCustomer.mockResolvedValue({
      id: "c2",
      storeId: "other",
      status: "active",
    });
    result = await completePosSale(actor, "st1", {
      ...baseInput,
      customerId: "c2",
      idempotencyKey: "key-cust-xstore",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("CUSTOMER_NOT_FOUND");
  });

  it("replays sequential checkout with the same idempotency key", async () => {
    const hash = hashPosCheckoutPayload(baseInput);
    findFirstOrder.mockResolvedValue(
      storedSale({ idempotencyPayloadHash: hash }),
    );

    const result = await completePosSale(actor, "st1", baseInput);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.replayed).toBe(true);
    expect(result.orderId).toBe("o-pos-1");
    expect(transaction).not.toHaveBeenCalled();
    expect(createMovement).not.toHaveBeenCalled();
  });

  it("conflicts when the same key is reused with a different payload", async () => {
    findFirstOrder.mockResolvedValue(
      storedSale({ idempotencyPayloadHash: "other-hash" }),
    );
    const result = await completePosSale(actor, "st1", baseInput);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("IDEMPOTENCY_KEY_REUSE");
    expect(result.status).toBe(409);
  });

  it("replays after unique violation from a concurrent first insert", async () => {
    const hash = hashPosCheckoutPayload(baseInput);
    findFirstOrder
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(storedSale({ idempotencyPayloadHash: hash }));

    transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Unique constraint", {
        code: "P2002",
        clientVersion: "test",
        meta: { target: ["storeId", "idempotencyKey"] },
      }),
    );

    const result = await completePosSale(actor, "st1", baseInput);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.replayed).toBe(true);
    expect(result.orderId).toBe("o-pos-1");
  });

  it("rejects fractional quantity for discrete products", async () => {
    const result = await completePosSale(actor, "st1", {
      ...baseInput,
      lines: [{ skuId: "s1", quantity: 2.5 }],
      amountTendered: 62.5,
      idempotencyKey: "key-disc-frac",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("INVALID_QUANTITY");
    expect(createOrder).not.toHaveBeenCalled();
  });

  it("accepts fractional quantity for measured products and prices by length", async () => {
    loadProductStateMock.mockResolvedValue(
      new Map([
        [
          "s1",
          {
            type: "stocked",
            status: "active",
            quantityMode: "measured",
            unitLabel: "m",
            name: "Item",
            code: "SKU-1",
          },
        ],
      ]),
    );
    findUniquePrice.mockResolvedValue({
      unitPrice: new Prisma.Decimal(100),
      storeId: "st1",
      skuId: "s1",
    });
    createOrder.mockImplementation(
      async (args: {
        data: {
          lines: {
            create: Array<{ skuId: string; quantity: Prisma.Decimal }>;
          };
          amountTendered: Prisma.Decimal;
          changeDue: Prisma.Decimal;
          discountAmount: Prisma.Decimal;
          paymentMethod: string;
          paymentReference?: string | null;
          customerId?: string | null;
          idempotencyPayloadHash?: string;
        };
      }) => {
        const sale = storedSale({
          idempotencyPayloadHash: args.data.idempotencyPayloadHash,
          amountTendered: args.data.amountTendered,
          changeDue: args.data.changeDue,
          discountAmount: args.data.discountAmount,
          paymentMethod: args.data.paymentMethod,
          paymentReference: args.data.paymentReference ?? null,
          customerId: args.data.customerId ?? null,
          lines: args.data.lines.create.map((l) => ({
            skuId: l.skuId,
            quantity: l.quantity,
            unitPrice: new Prisma.Decimal(100),
            sku: {
              code: "CABLE-1",
              product: { name: "Cable", unitLabel: "m" },
            },
          })),
        });
        findFirstOrThrowOrder.mockResolvedValue(sale);
        return {
          id: "o-pos-1",
          lines: args.data.lines.create.map((l) => ({
            skuId: l.skuId,
            quantity: l.quantity,
          })),
        };
      },
    );

    const result = await completePosSale(actor, "st1", {
      warehouseId: "w-main",
      lines: [{ skuId: "s1", quantity: 4.5 }],
      paymentMethod: "CASH",
      amountTendered: 450,
      discountAmount: 0,
      idempotencyKey: "key-measured",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.subtotal).toBe(450);
    expect(result.grandTotal).toBe(450);
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lines: {
            create: [
              expect.objectContaining({
                quantity: new Prisma.Decimal(4.5),
                unitPrice: new Prisma.Decimal(100),
              }),
            ],
          },
        }),
      }),
    );
  });

  it("rejects measured quantity finer than 4 decimal places", async () => {
    loadProductStateMock.mockResolvedValue(
      new Map([
        [
          "s1",
          {
            type: "stocked",
            status: "active",
            quantityMode: "measured",
            unitLabel: "m",
            name: "Item",
            code: "SKU-1",
          },
        ],
      ]),
    );
    const result = await completePosSale(actor, "st1", {
      warehouseId: "w-main",
      lines: [{ skuId: "s1", quantity: 1.00001 }],
      paymentMethod: "CASH",
      amountTendered: 100,
      discountAmount: 0,
      idempotencyKey: "key-precision",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("INVALID_QUANTITY");
  });
});
