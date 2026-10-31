import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const {
  findManyOrders,
  countOrders,
  findFirstOrder,
  canInStoreMock,
} = vi.hoisted(() => ({
  findManyOrders: vi.fn(),
  countOrders: vi.fn(),
  findFirstOrder: vi.fn(),
  canInStoreMock: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    salesOrder: {
      findMany: findManyOrders,
      count: countOrders,
      findFirst: findFirstOrder,
    },
  },
}));

vi.mock("@/server/tenancy/store-access", () => ({
  canInStore: canInStoreMock,
}));

import {
  getPosSaleByReceipt,
  listPosSales,
} from "@/server/pos/pos-queries";

const actor = { id: "u1", role: "admin" as const };

describe("pos-queries store isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    canInStoreMock.mockImplementation(
      async (_u: unknown, perm: string) => perm === "pos.checkout",
    );
  });

  it("lists only POS channel for the authenticated store", async () => {
    countOrders.mockResolvedValue(1);
    findManyOrders.mockResolvedValue([
      {
        id: "o1",
        receiptNumber: "POS-20261030-0001",
        customerId: null,
        customer: null,
        paymentMethod: "CASH",
        paymentReference: null,
        discountAmount: new Prisma.Decimal(0),
        amountTendered: new Prisma.Decimal(10),
        changeDue: new Prisma.Decimal(0),
        fulfilledAt: new Date("2026-10-30T12:00:00Z"),
        createdAt: new Date("2026-10-30T12:00:00Z"),
        createdBy: { name: "Cashier" },
        lines: [
          {
            quantity: new Prisma.Decimal(1),
            unitPrice: new Prisma.Decimal(10),
          },
        ],
        _count: { lines: 1 },
      },
    ]);

    const result = await listPosSales(actor, "st1", { page: 1, pageSize: 20 });
    expect(result.ok).toBe(true);
    expect(findManyOrders).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          storeId: "st1",
          channel: "POS",
        }),
      }),
    );
  });

  it("rejects unauthorized history access", async () => {
    canInStoreMock.mockResolvedValue(false);
    const result = await listPosSales(actor, "st1", { page: 1, pageSize: 20 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(403);
  });

  it("receipt lookup scopes by store and returns 404 when missing", async () => {
    findFirstOrder.mockResolvedValue(null);
    const result = await getPosSaleByReceipt(
      actor,
      "st1",
      "POS-OTHER-STORE",
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(404);
    expect(findFirstOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          storeId: "st1",
          channel: "POS",
          receiptNumber: "POS-OTHER-STORE",
        }),
      }),
    );
  });
});
