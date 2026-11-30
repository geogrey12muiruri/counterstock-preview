import { describe, expect, it } from "vitest";
import {
  assignmentRequirementSchema,
  setupRequirementsSchema,
  storeRequirementSchema,
} from "@/server/setup-agent/types";

describe("setup requirements schemas", () => {
  it("accepts valid store requirements", () => {
    const parsed = storeRequirementSchema.safeParse({
      key: "shop_a",
      name: "  Shop A ",
      code: "A1",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.name).toBe("Shop A");
      expect(parsed.data.code).toBe("A1");
    }
  });

  it("rejects invalid store keys", () => {
    expect(
      storeRequirementSchema.safeParse({ key: "bad key", name: "X" }).success,
    ).toBe(false);
  });

  it("requires exactly one store reference on assignments", () => {
    expect(
      assignmentRequirementSchema.safeParse({
        email: "a@example.com",
        storeKey: "shop_a",
      }).success,
    ).toBe(true);
    expect(
      assignmentRequirementSchema.safeParse({
        email: "a@example.com",
        existingStoreId: "st1",
      }).success,
    ).toBe(true);
    expect(
      assignmentRequirementSchema.safeParse({
        email: "a@example.com",
        storeKey: "shop_a",
        existingStoreId: "st1",
      }).success,
    ).toBe(false);
    expect(
      assignmentRequirementSchema.safeParse({
        email: "a@example.com",
      }).success,
    ).toBe(false);
  });

  it("defaults empty stores, assignments, prices and opening stock", () => {
    const parsed = setupRequirementsSchema.safeParse({});
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.stores).toEqual([]);
      expect(parsed.data.assignments).toEqual([]);
      expect(parsed.data.prices).toEqual([]);
      expect(parsed.data.openingStock).toEqual([]);
    }
  });
});
