import { describe, expect, it } from "vitest";
import {
  createWarehouseBodySchema,
  updateWarehouseBodySchema,
  warehouseTypeLabel,
  WAREHOUSE_TYPES,
} from "@/lib/validations/warehouse";

describe("warehouse validation", () => {
  it("accepts create with name and defaults type to main", () => {
    const parsed = createWarehouseBodySchema.safeParse({ name: " Dock A " });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.name).toBe("Dock A");
      expect(parsed.data.type).toBe("main");
      expect(parsed.data.code).toBeUndefined();
    }
  });

  it("rejects empty name", () => {
    expect(createWarehouseBodySchema.safeParse({ name: "  " }).success).toBe(
      false,
    );
  });

  it("accepts known types only", () => {
    for (const type of WAREHOUSE_TYPES) {
      expect(
        createWarehouseBodySchema.safeParse({ name: "X", type }).success,
      ).toBe(true);
    }
    expect(
      createWarehouseBodySchema.safeParse({ name: "X", type: "vault" }).success,
    ).toBe(false);
  });

  it("update allows status toggle", () => {
    const parsed = updateWarehouseBodySchema.safeParse({
      status: "inactive",
    });
    expect(parsed.success).toBe(true);
  });

  it("labels types for UI", () => {
    expect(warehouseTypeLabel("main")).toBe("Main");
    expect(warehouseTypeLabel("satellite")).toBe("Satellite");
  });
});
