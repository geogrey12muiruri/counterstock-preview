import { describe, expect, it } from "vitest";
import {
  inventoryRowMatchesQuery,
  scoreInventorySearchMatch,
  tokenizeInventoryQuery,
} from "@/lib/inventory/inventory-search";

describe("inventory search", () => {
  const row = {
    productName: "ATROPINE INJ.1ML",
    skuCode: "PRD-ATROPINE-INJ-1ML",
    warehouseName: "Main warehouse",
    description: "Emergency tray",
  };

  it("tokenizes on whitespace", () => {
    expect(tokenizeInventoryQuery("  atro  inj ")).toEqual(["atro", "inj"]);
  });

  it("requires every token to match some field", () => {
    expect(inventoryRowMatchesQuery(row, "atro main")).toBe(true);
    expect(inventoryRowMatchesQuery(row, "atro westland")).toBe(false);
    expect(inventoryRowMatchesQuery(row, "emergency")).toBe(true);
  });

  it("matches SKU ignoring hyphens", () => {
    expect(inventoryRowMatchesQuery(row, "prdatropine")).toBe(true);
    expect(inventoryRowMatchesQuery(row, "PRD-ATROPINE")).toBe(true);
  });

  it("scores exact SKU higher than loose name match", () => {
    const exact = scoreInventorySearchMatch(row, "PRD-ATROPINE-INJ-1ML");
    const loose = scoreInventorySearchMatch(row, "inj");
    expect(exact).toBeGreaterThan(loose);
  });
});
