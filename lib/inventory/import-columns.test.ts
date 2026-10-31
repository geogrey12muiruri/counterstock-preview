import { describe, expect, it } from "vitest";
import {
  normalizeInventoryCsvRows,
  suggestInventoryColumnMapping,
  requiredInventoryFieldsMissing,
} from "@/lib/inventory/import-columns";

describe("inventory import columns", () => {
  it("suggests mapping from common aliases", () => {
    const mapping = suggestInventoryColumnMapping([
      "Warehouse Name",
      "SKU Code",
      "Qty",
      "Notes",
      "Mode",
    ]);
    // headers are normalized by parseCsv; simulate normalized keys
    const mapping2 = suggestInventoryColumnMapping([
      "warehouse_name",
      "sku_code",
      "qty",
      "notes",
      "mode",
    ]);
    expect(mapping2.warehouse).toBe("warehouse_name");
    expect(mapping2.sku).toBe("sku_code");
    expect(mapping2.quantity).toBe("qty");
    expect(requiredInventoryFieldsMissing(mapping2)).toEqual([]);
    void mapping;
  });

  it("normalizes rows and flags duplicate warehouse+sku", () => {
    const result = normalizeInventoryCsvRows(
      [
        {
          warehouse: "Main",
          sku: "SKU-1",
          quantity: "10",
          mode: "opening",
        },
        {
          warehouse: "Main",
          sku: "SKU-1",
          quantity: "5",
          mode: "opening",
        },
        {
          warehouse: "Main",
          sku: "SKU-2",
          quantity: "3",
          mode: "receipt",
        },
      ],
      {
        warehouse: "warehouse",
        sku: "sku",
        quantity: "quantity",
        mode: "mode",
      },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toHaveLength(2);
    expect(result.duplicateKeys.length).toBeGreaterThan(0);
    expect(result.rows[1]?.mode).toBe("receipt");
  });

  it("rejects non-integer quantity via warnings", () => {
    const result = normalizeInventoryCsvRows(
      [{ warehouse: "Main", sku: "A", quantity: "1.5" }],
      { warehouse: "warehouse", sku: "sku", quantity: "quantity" },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toHaveLength(0);
    expect(result.warnings[0]).toMatch(/integer/i);
  });
});
