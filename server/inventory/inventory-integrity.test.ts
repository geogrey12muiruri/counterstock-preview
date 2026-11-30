import { describe, expect, it } from "vitest";
import {
  compareDecimalLike,
  findingDuplicateOpening,
  findingMovementChainBreak,
  findingOnHandVsMovements,
  findingReservedVsConfirmed,
} from "@/server/inventory/inventory-integrity";

describe("inventory integrity pure checks (G26)", () => {
  it("compares decimals with tolerance", () => {
    expect(compareDecimalLike(10, 10)).toBe(true);
    expect(compareDecimalLike(10.0000000001, 10)).toBe(true);
    expect(compareDecimalLike(10, 11)).toBe(false);
  });

  it("flags on-hand vs ledger mismatch", () => {
    const hit = findingOnHandVsMovements({
      warehouseId: "w1",
      skuId: "s1",
      onHand: 12,
      ledgerSum: 10,
    });
    expect(hit?.code).toBe("ON_HAND_VS_MOVEMENTS");
    expect(hit?.expected).toBe(10);
    expect(hit?.actual).toBe(12);
    expect(
      findingOnHandVsMovements({
        warehouseId: "w1",
        skuId: "s1",
        onHand: 10,
        ledgerSum: 10,
      }),
    ).toBeNull();
  });

  it("flags reserved vs confirmed mismatch", () => {
    const hit = findingReservedVsConfirmed({
      warehouseId: "w1",
      skuId: "s1",
      reserved: 3,
      confirmedQty: 1,
    });
    expect(hit?.code).toBe("RESERVED_VS_CONFIRMED_ORDERS");
    expect(
      findingReservedVsConfirmed({
        warehouseId: "w1",
        skuId: "s1",
        reserved: 2,
        confirmedQty: 2,
      }),
    ).toBeNull();
  });

  it("flags duplicate openings", () => {
    expect(
      findingDuplicateOpening({
        warehouseId: "w1",
        skuId: "s1",
        openingCount: 2,
      })?.code,
    ).toBe("DUPLICATE_OPENING_STOCK");
    expect(
      findingDuplicateOpening({
        warehouseId: "w1",
        skuId: "s1",
        openingCount: 1,
      }),
    ).toBeNull();
  });

  it("flags movement snapshot arithmetic breaks", () => {
    const hit = findingMovementChainBreak({
      warehouseId: "w1",
      skuId: "s1",
      movementId: "m1",
      quantityBefore: 5,
      quantityDelta: 2,
      quantityAfter: 9,
    });
    expect(hit?.code).toBe("MOVEMENT_CHAIN_BREAK");
    expect(hit?.expected).toBe(7);
    expect(
      findingMovementChainBreak({
        warehouseId: "w1",
        skuId: "s1",
        movementId: "m1",
        quantityBefore: 5,
        quantityDelta: 2,
        quantityAfter: 7,
      }),
    ).toBeNull();
  });
});
