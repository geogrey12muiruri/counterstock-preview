import { describe, expect, it } from "vitest";
import {
  normalizeInventoryCsvRows,
  suggestInventoryColumnMapping,
  requiredInventoryFieldsMissing,
} from "@/lib/inventory/import-columns";

describe("inventory import columns", () => {
  it("suggests mapping from common aliases", () => {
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
  });

  it("does not require warehouse mapping when a default destination exists", () => {
    const mapping = suggestInventoryColumnMapping(["sku", "quantity"]);
    expect(
      requiredInventoryFieldsMissing(mapping, { warehouseRequired: false }),
    ).toEqual([]);
    expect(requiredInventoryFieldsMissing(mapping)).toEqual(["warehouse"]);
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

  it("applies defaultMode when Mode column is absent", () => {
    const result = normalizeInventoryCsvRows(
      [{ warehouse: "Main", sku: "A", quantity: "4" }],
      { warehouse: "warehouse", sku: "sku", quantity: "quantity" },
      2,
      { defaultMode: "receipt" },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.mode).toBe("receipt");
  });

  it("applies defaultMode when Mode cell is blank", () => {
    const result = normalizeInventoryCsvRows(
      [{ warehouse: "Main", sku: "A", quantity: "4", mode: "  " }],
      {
        warehouse: "warehouse",
        sku: "sku",
        quantity: "quantity",
        mode: "mode",
      },
      2,
      { defaultMode: "receipt" },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows[0]?.mode).toBe("receipt");
  });

  it("respects explicit Mode values over defaultMode", () => {
    const result = normalizeInventoryCsvRows(
      [
        { warehouse: "Main", sku: "A", quantity: "4", mode: "opening" },
        { warehouse: "Main", sku: "B", quantity: "2", mode: "receive" },
      ],
      {
        warehouse: "warehouse",
        sku: "sku",
        quantity: "quantity",
        mode: "mode",
      },
      2,
      { defaultMode: "receipt" },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows.map((r) => r.mode)).toEqual(["opening", "receipt"]);
  });

  it("warns on invalid Mode values instead of coercing", () => {
    const result = normalizeInventoryCsvRows(
      [{ warehouse: "Main", sku: "A", quantity: "4", mode: "transfer" }],
      {
        warehouse: "warehouse",
        sku: "sku",
        quantity: "quantity",
        mode: "mode",
      },
      2,
      { defaultMode: "opening" },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toHaveLength(0);
    expect(result.warnings[0]).toMatch(/invalid mode/i);
  });

  it("fills warehouse from default when column is absent", () => {
    const result = normalizeInventoryCsvRows(
      [{ sku: "A", quantity: "9" }],
      { sku: "sku", quantity: "quantity" },
      2,
      {
        defaultMode: "opening",
        defaultWarehouseText: "Main warehouse",
      },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.warehouse).toBe("Main warehouse");
  });

  it("does not override an explicit warehouse cell with the default", () => {
    const result = normalizeInventoryCsvRows(
      [{ warehouse: "East Depot", sku: "A", quantity: "9" }],
      { warehouse: "warehouse", sku: "sku", quantity: "quantity" },
      2,
      {
        defaultMode: "opening",
        defaultWarehouseText: "Main warehouse",
      },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows[0]?.warehouse).toBe("East Depot");
  });

  it("uses default warehouse when mapped warehouse cell is blank", () => {
    const result = normalizeInventoryCsvRows(
      [{ warehouse: "", sku: "A", quantity: "9" }],
      { warehouse: "warehouse", sku: "sku", quantity: "quantity" },
      2,
      {
        defaultMode: "opening",
        defaultWarehouseText: "Main warehouse",
      },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows[0]?.warehouse).toBe("Main warehouse");
  });

  it("requires warehouse mapping when no default destination is provided", () => {
    const result = normalizeInventoryCsvRows(
      [{ sku: "A", quantity: "9" }],
      { sku: "sku", quantity: "quantity" },
      2,
      { defaultMode: "opening" },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/warehouse/i);
  });
});
