import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { applyStockChange } from "@/server/inventory/apply-stock-change";
import { InventoryError } from "@/server/inventory/inventory-errors";

const executeRaw = vi.fn();
const queryRaw = vi.fn();
const movementCreate = vi.fn();
const balanceUpdate = vi.fn();

function tx() {
  return {
    $executeRaw: executeRaw,
    $queryRaw: queryRaw,
    stockMovement: { create: movementCreate },
    inventoryBalance: { update: balanceUpdate },
  };
}

function lockedRow(onHand: number, reserved = 0) {
  return [
    {
      id: "b1",
      organizationId: "org1",
      quantityOnHand: new Prisma.Decimal(onHand),
      quantityReserved: new Prisma.Decimal(reserved),
    },
  ];
}

describe("applyStockChange", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    executeRaw.mockResolvedValue(1);
    movementCreate.mockResolvedValue({ id: "m1" });
    balanceUpdate.mockResolvedValue({});
  });

  it("applies positive delta and writes movement + balance", async () => {
    queryRaw.mockResolvedValue(lockedRow(10));

    const result = await applyStockChange(tx() as never, {
      warehouseId: "w1",
      skuId: "s1",
      movementType: "RECEIPT",
      quantityDelta: 5,
      createdById: "u1",
    });

    expect(result).toEqual({
      balanceId: "b1",
      quantityBefore: 10,
      quantityAfter: 15,
      quantityDelta: 5,
      movementId: "m1",
    });
    expect(movementCreate).toHaveBeenCalledOnce();
    expect(movementCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ organizationId: "org1" }) }),
    );
    expect(balanceUpdate).toHaveBeenCalledOnce();
  });

  it("rejects insufficient stock", async () => {
    queryRaw.mockResolvedValue(lockedRow(3));

    await expect(
      applyStockChange(tx() as never, {
        warehouseId: "w1",
        skuId: "s1",
        movementType: "ADJUSTMENT",
        quantityDelta: -5,
        reasonCode: "LOSS",
        createdById: "u1",
      }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_STOCK" } satisfies Partial<InventoryError>);
  });

  it("rejects a decrease that would leave on hand below reserved", async () => {
    queryRaw.mockResolvedValue(lockedRow(10, 8));

    await expect(
      applyStockChange(tx() as never, {
        warehouseId: "w1",
        skuId: "s1",
        movementType: "ADJUSTMENT",
        quantityDelta: -3,
        reasonCode: "DAMAGE",
        createdById: "u1",
      }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_AVAILABLE" });
    expect(movementCreate).not.toHaveBeenCalled();
    expect(balanceUpdate).not.toHaveBeenCalled();
  });

  it("allows a decrease down to exactly the reserved quantity", async () => {
    queryRaw.mockResolvedValue(lockedRow(10, 8));

    const result = await applyStockChange(tx() as never, {
      warehouseId: "w1",
      skuId: "s1",
      movementType: "ADJUSTMENT",
      quantityDelta: -2,
      reasonCode: "DAMAGE",
      createdById: "u1",
    });
    expect(result.quantityAfter).toBe(8);
  });

  it("validates setTo against the final balance, not the delta", async () => {
    queryRaw.mockResolvedValue(lockedRow(10, 6));

    await expect(
      applyStockChange(tx() as never, {
        warehouseId: "w1",
        skuId: "s1",
        movementType: "ADJUSTMENT",
        setToQuantity: 5,
        reasonCode: "COUNT",
        createdById: "u1",
      }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_AVAILABLE" });
    expect(balanceUpdate).not.toHaveBeenCalled();
  });

  it("computes setTo delta under lock and rejects noop", async () => {
    queryRaw.mockResolvedValue(lockedRow(8));

    await expect(
      applyStockChange(tx() as never, {
        warehouseId: "w1",
        skuId: "s1",
        movementType: "ADJUSTMENT",
        setToQuantity: 8,
        reasonCode: "COUNT",
        createdById: "u1",
      }),
    ).rejects.toMatchObject({ code: "NOOP_ADJUSTMENT" });
  });

  it("invokes assertDelta after lock for setTo", async () => {
    queryRaw.mockResolvedValue(lockedRow(8));
    const assertDelta = vi.fn();

    await applyStockChange(tx() as never, {
      warehouseId: "w1",
      skuId: "s1",
      movementType: "ADJUSTMENT",
      setToQuantity: 5,
      reasonCode: "COUNT",
      createdById: "u1",
      assertDelta,
    });

    expect(assertDelta).toHaveBeenCalledWith(-3, 8);
  });

  it("rejects zero delta", async () => {
    await expect(
      applyStockChange(tx() as never, {
        warehouseId: "w1",
        skuId: "s1",
        movementType: "ADJUSTMENT",
        quantityDelta: 0,
        reasonCode: "OTHER",
        createdById: "u1",
      }),
    ).rejects.toMatchObject({ code: "INVALID_QUANTITY" });
  });
});
