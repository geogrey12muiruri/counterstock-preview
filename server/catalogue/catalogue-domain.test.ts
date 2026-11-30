import { describe, expect, it } from "vitest";
import {
  canTransitionProductStatus,
  isProductMetadataEditable,
  PRODUCT_LIFECYCLE_ACTIONS,
  resolveLifecycleAction,
} from "@/server/catalogue/lifecycle";
import {
  wouldCreateCategoryCycle,
  isSiblingNameTaken,
} from "@/server/catalogue/category-tree";
import {
  generateSkuCodeFromName,
  isValidSkuCode,
  normalizeSkuCode,
} from "@/server/catalogue/sku-normalize";
import { createProductBodySchema } from "@/lib/validations/catalogue";

describe("normalizeSkuCode", () => {
  it("trims and uppercases", () => {
    expect(normalizeSkuCode("  abc-01  ")).toBe("ABC-01");
  });

  it("validates charset", () => {
    expect(isValidSkuCode("PRD-BEATS-01")).toBe(true);
    expect(isValidSkuCode("bad sku")).toBe(false);
  });

  it("generates from name", () => {
    expect(generateSkuCodeFromName("Beats Headphones")).toBe(
      "PRD-BEATS-HEADPHONES",
    );
  });
});

describe("product lifecycle", () => {
  it("allows draft → active / archived", () => {
    expect(canTransitionProductStatus("draft", "active")).toBe(true);
    expect(canTransitionProductStatus("draft", "archived")).toBe(true);
    expect(canTransitionProductStatus("draft", "inactive")).toBe(false);
  });

  it("archived only restores to inactive", () => {
    expect(canTransitionProductStatus("archived", "active")).toBe(false);
    expect(canTransitionProductStatus("archived", "draft")).toBe(false);
    expect(canTransitionProductStatus("archived", "inactive")).toBe(true);
  });

  it("full 5×5 transition table (spec §7.2)", () => {
    const statuses = ["draft", "active", "inactive", "discontinued", "archived"] as const;
    const allowed = new Set([
      "draft>active",
      "draft>archived",
      "active>inactive",
      "active>discontinued",
      "inactive>active",
      "inactive>discontinued",
      "discontinued>archived",
      "archived>inactive",
    ]);
    for (const from of statuses) {
      for (const to of statuses) {
        expect(canTransitionProductStatus(from, to), `${from} → ${to}`).toBe(
          allowed.has(`${from}>${to}`),
        );
      }
    }
  });

  it("each action is valid only from its own source states", () => {
    const statuses = ["draft", "active", "inactive", "discontinued", "archived"] as const;
    const expected: Record<string, Partial<Record<(typeof statuses)[number], string>>> = {
      activate: { draft: "active", inactive: "active" },
      deactivate: { active: "inactive" },
      discontinue: { active: "discontinued", inactive: "discontinued" },
      archive: { draft: "archived", discontinued: "archived" },
      restore: { archived: "inactive" },
    };
    for (const action of PRODUCT_LIFECYCLE_ACTIONS) {
      for (const from of statuses) {
        expect(resolveLifecycleAction(from, action), `${action} from ${from}`).toBe(
          expected[action]![from] ?? null,
        );
      }
    }
  });

  it("metadata editable only for draft/active/inactive", () => {
    expect(isProductMetadataEditable("draft")).toBe(true);
    expect(isProductMetadataEditable("discontinued")).toBe(false);
    expect(isProductMetadataEditable("archived")).toBe(false);
  });
});

describe("category tree", () => {
  const nodes = [
    { id: "a", parentId: null },
    { id: "b", parentId: "a" },
    { id: "c", parentId: "b" },
  ];

  it("detects cycles", () => {
    expect(wouldCreateCategoryCycle(nodes, "a", "c")).toBe(true);
    expect(wouldCreateCategoryCycle(nodes, "c", "a")).toBe(false);
    expect(wouldCreateCategoryCycle(nodes, "b", "b")).toBe(true);
  });

  it("sibling names", () => {
    expect(
      isSiblingNameTaken(
        [
          { id: "1", name: "Phones" },
          { id: "2", name: "Laptops" },
        ],
        "phones",
      ),
    ).toBe(true);
    expect(
      isSiblingNameTaken([{ id: "1", name: "Phones" }], "phones", "1"),
    ).toBe(false);
  });
});

describe("createProductBodySchema", () => {
  it("derives isStockable from type and forces non_stocked tracking to none", () => {
    const nonStocked = createProductBodySchema.safeParse({
      name: "Service fee",
      storeId: "st1",
      type: "non_stocked",
      trackingPolicy: "none",
    });
    expect(nonStocked.success).toBe(true);
    if (nonStocked.success) {
      expect(nonStocked.data.isStockable).toBe(false);
      expect(nonStocked.data.trackingPolicy).toBe("none");
    }
    const stocked = createProductBodySchema.safeParse({
      name: "Widget",
      storeId: "st1",
    });
    expect(stocked.success && stocked.data.isStockable).toBe(true);
  });

  it("rejects lot/serial tracking on create (G5)", () => {
    const lot = createProductBodySchema.safeParse({
      name: "Widget",
      storeId: "st1",
      type: "stocked",
      trackingPolicy: "lot",
    });
    expect(lot.success).toBe(false);
    const serial = createProductBodySchema.safeParse({
      name: "Widget",
      storeId: "st1",
      trackingPolicy: "serial",
    });
    expect(serial.success).toBe(false);
    // Non-stocked + lot is also rejected (no silent coerce of unsupported values).
    const nonStockedLot = createProductBodySchema.safeParse({
      name: "Service fee",
      storeId: "st1",
      type: "non_stocked",
      trackingPolicy: "lot",
    });
    expect(nonStockedLot.success).toBe(false);
  });

  it("rejects an isStockable value that contradicts type", () => {
    expect(
      createProductBodySchema.safeParse({
        name: "Service fee",
        storeId: "st1",
        type: "non_stocked",
        isStockable: true,
      }).success,
    ).toBe(false);
    expect(
      createProductBodySchema.safeParse({
        name: "Widget",
        storeId: "st1",
        type: "stocked",
        isStockable: false,
      }).success,
    ).toBe(false);
  });

  it("treats null brand and unitLabel as omitted optionals", () => {
    const parsed = createProductBodySchema.safeParse({
      name: "Pelikan",
      storeId: "st1",
      brand: null,
      unitLabel: null,
      type: "stocked",
      trackingPolicy: "none",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.brand).toBeUndefined();
      expect(parsed.data.unitLabel).toBeUndefined();
      expect(parsed.data.trackingPolicy).toBe("none");
    }
  });

  it("defaults activate to true so new products are stock-ready", () => {
    const parsed = createProductBodySchema.safeParse({
      name: "Pelikan",
      storeId: "st1",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.activate).toBe(true);
      expect(parsed.data.enableForStore).toBe(true);
    }
  });
});
