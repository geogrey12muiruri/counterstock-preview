import { describe, expect, it } from "vitest";
import {
  SERVICE_SALES_LINE_WRITES_ENABLED,
  assertServiceSalesLineWritesAllowed,
} from "@/lib/sales/service-sales-write-gate";
import { productLineSnapshotFields } from "@/server/catalogue/commitment-eligibility";

describe("service sales write gate (Phase 1)", () => {
  it("keeps SERVICE sales-line writes disabled", () => {
    expect(SERVICE_SALES_LINE_WRITES_ENABLED).toBe(false);
    expect(() => assertServiceSalesLineWritesAllowed()).toThrow(
      /not enabled yet/i,
    );
  });
});

describe("productLineSnapshotFields", () => {
  it("builds PRODUCT snapshots from sku product state", () => {
    expect(
      productLineSnapshotFields({
        type: "stocked",
        status: "active",
        quantityMode: "discrete",
        unitLabel: "pcs",
        name: "Widget",
        code: "W-1",
      }),
    ).toEqual({
      lineKind: "PRODUCT",
      nameSnapshot: "Widget",
      codeSnapshot: "W-1",
      unitLabelSnapshot: "pcs",
    });
  });
});
