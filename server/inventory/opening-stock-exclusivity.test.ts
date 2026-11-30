import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import {
  OPENING_STOCK_UNIQUE_INDEX,
  isOpeningStockUniqueViolation,
} from "@/server/inventory/opening-stock-exclusivity";

function p2002(
  meta: Record<string, unknown>,
  message = "Unique constraint failed on the fields: (`warehouseId`,`skuId`)",
) {
  return new Prisma.PrismaClientKnownRequestError(message, {
    code: "P2002",
    clientVersion: "6.19.0",
    meta,
  });
}

describe("isOpeningStockUniqueViolation", () => {
  it("matches verified rehearsal shape: StockMovement + warehouseId/skuId", () => {
    expect(
      isOpeningStockUniqueViolation(
        p2002({
          modelName: "StockMovement",
          target: ["warehouseId", "skuId"],
        }),
      ),
    ).toBe(true);
  });

  it("matches the same field set regardless of target order", () => {
    expect(
      isOpeningStockUniqueViolation(
        p2002({
          modelName: "StockMovement",
          target: ["skuId", "warehouseId"],
        }),
      ),
    ).toBe(true);
  });

  it("rejects StockMovement with only one of the G1 fields", () => {
    expect(
      isOpeningStockUniqueViolation(
        p2002({
          modelName: "StockMovement",
          target: ["warehouseId"],
        }),
      ),
    ).toBe(false);
  });

  it("rejects StockMovement when target includes extra fields", () => {
    expect(
      isOpeningStockUniqueViolation(
        p2002({
          modelName: "StockMovement",
          target: ["warehouseId", "skuId", "movementType"],
        }),
      ),
    ).toBe(false);
  });

  it("rejects Product with the same target field names", () => {
    expect(
      isOpeningStockUniqueViolation(
        p2002({
          modelName: "Product",
          target: ["warehouseId", "skuId"],
        }),
      ),
    ).toBe(false);
  });

  it("rejects unrelated Sku unique violations", () => {
    expect(
      isOpeningStockUniqueViolation(
        p2002({
          modelName: "Sku",
          target: ["organizationId", "code"],
        }),
      ),
    ).toBe(false);
  });

  it("rejects Product organizationId/code unique violations", () => {
    expect(
      isOpeningStockUniqueViolation(
        p2002({
          modelName: "Product",
          target: ["organizationId", "code"],
        }),
      ),
    ).toBe(false);
  });

  it("rejects non-P2002 errors even with matching metadata", () => {
    const err = new Prisma.PrismaClientKnownRequestError("Other", {
      code: "P2003",
      clientVersion: "6.19.0",
      meta: {
        modelName: "StockMovement",
        target: ["warehouseId", "skuId"],
      },
    });
    expect(isOpeningStockUniqueViolation(err)).toBe(false);
    expect(isOpeningStockUniqueViolation(new Error("boom"))).toBe(false);
  });

  it("rejects missing or malformed metadata", () => {
    expect(isOpeningStockUniqueViolation(p2002({}))).toBe(false);
    expect(
      isOpeningStockUniqueViolation(
        p2002({ modelName: "StockMovement", target: null }),
      ),
    ).toBe(false);
    expect(
      isOpeningStockUniqueViolation(
        p2002({
          modelName: "StockMovement",
          target: ["warehouseId", 42],
        }),
      ),
    ).toBe(false);
    expect(
      isOpeningStockUniqueViolation(
        p2002({
          modelName: "StockMovement",
          target: ["warehouseId", "skuId", "skuId"],
        }),
      ),
    ).toBe(false);
  });

  it("still matches P2002 on the G1 index name in target", () => {
    expect(
      isOpeningStockUniqueViolation(
        p2002({ target: [OPENING_STOCK_UNIQUE_INDEX] }),
      ),
    ).toBe(true);
  });

  it("still matches P2002 when constraint meta names the G1 index", () => {
    expect(
      isOpeningStockUniqueViolation(
        p2002({ constraint: OPENING_STOCK_UNIQUE_INDEX }),
      ),
    ).toBe(true);
  });

  it("still matches when the index name appears only in the message", () => {
    expect(
      isOpeningStockUniqueViolation(
        p2002(
          { modelName: "StockMovement" },
          `Unique constraint failed on the constraint: \`${OPENING_STOCK_UNIQUE_INDEX}\``,
        ),
      ),
    ).toBe(true);
  });
});
