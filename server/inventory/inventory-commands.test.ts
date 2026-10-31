import { describe, expect, it } from "vitest";
import {
  assertPhysicalMutationAllowed,
  type PhysicalGateContext,
} from "@/server/inventory/inventory-commands";
import { InventoryError } from "@/server/inventory/inventory-errors";
import {
  adjustStockBodySchema,
  openingStockBodySchema,
  receiveStockBodySchema,
} from "@/lib/validations/inventory";

const active: PhysicalGateContext = {
  warehouseStatus: "active",
  productStatus: "active",
  productType: "stocked",
};

function expectFail(fn: () => void, code: string) {
  try {
    fn();
    expect.fail("expected InventoryError");
  } catch (e) {
    expect(e).toBeInstanceOf(InventoryError);
    expect((e as InventoryError).code).toBe(code);
  }
}

describe("assertPhysicalMutationAllowed", () => {
  it("allows both directions for an active stocked product in an active warehouse", () => {
    expect(() => assertPhysicalMutationAllowed("increase", active)).not.toThrow();
    expect(() => assertPhysicalMutationAllowed("decrease", active)).not.toThrow();
  });

  it("checks no lifecycle: committed work proceeds after the product leaves active (D-1)", () => {
    for (const status of ["inactive", "discontinued", "archived"] as const) {
      const ctx = { ...active, productStatus: status };
      expect(() => assertPhysicalMutationAllowed("increase", ctx)).not.toThrow();
      expect(() => assertPhysicalMutationAllowed("decrease", ctx)).not.toThrow();
    }
  });

  it("blocks decrease for draft (vacuous: draft can never hold stock)", () => {
    const ctx = { ...active, productStatus: "draft" as const };
    expectFail(
      () => assertPhysicalMutationAllowed("decrease", ctx),
      "PRODUCT_STATUS_BLOCKED",
    );
  });

  it("blocks any movement for non_stocked", () => {
    const ctx = { ...active, productType: "non_stocked" as const };
    expectFail(() => assertPhysicalMutationAllowed("increase", ctx), "SKU_NOT_STOCKABLE");
    expectFail(() => assertPhysicalMutationAllowed("decrease", ctx), "SKU_NOT_STOCKABLE");
  });

  it("blocks any movement when the warehouse is inactive", () => {
    const ctx = { ...active, warehouseStatus: "inactive" };
    expectFail(() => assertPhysicalMutationAllowed("decrease", ctx), "WAREHOUSE_INACTIVE");
    expectFail(() => assertPhysicalMutationAllowed("increase", ctx), "WAREHOUSE_INACTIVE");
  });
});

describe("inventory Zod schemas (Phase 2 quantity scale)", () => {
  it("accepts fractional opening quantity at schema level (mode enforced in commands)", () => {
    const r = openingStockBodySchema.safeParse({
      warehouseId: "w1",
      skuId: "s1",
      quantity: 1.5,
    });
    expect(r.success).toBe(true);
  });

  it("rejects opening quantity finer than 4 decimal places", () => {
    const r = openingStockBodySchema.safeParse({
      warehouseId: "w1",
      skuId: "s1",
      quantity: 1.00001,
    });
    expect(r.success).toBe(false);
  });

  it("rejects opening quantity 0", () => {
    const r = openingStockBodySchema.safeParse({
      warehouseId: "w1",
      skuId: "s1",
      quantity: 0,
    });
    expect(r.success).toBe(false);
  });

  it("accepts integer receipt", () => {
    const r = receiveStockBodySchema.safeParse({
      warehouseId: "w1",
      skuId: "s1",
      quantity: 10,
    });
    expect(r.success).toBe(true);
  });

  it("accepts measured-scale receipt quantity", () => {
    const r = receiveStockBodySchema.safeParse({
      warehouseId: "w1",
      skuId: "s1",
      quantity: 4.5,
    });
    expect(r.success).toBe(true);
  });

  it("requires reason for adjustment", () => {
    const r = adjustStockBodySchema.safeParse({
      warehouseId: "w1",
      skuId: "s1",
      mode: "delta",
      quantityDelta: -2,
    });
    expect(r.success).toBe(false);
  });

  it("accepts setTo adjustment with reason", () => {
    const r = adjustStockBodySchema.safeParse({
      warehouseId: "w1",
      skuId: "s1",
      mode: "setTo",
      countedQuantity: 5,
      reasonCode: "COUNT",
    });
    expect(r.success).toBe(true);
  });
});
