import { describe, expect, it } from "vitest";
import {
  parseCsv,
  toCsv,
  PRODUCT_CSV_HEADERS,
} from "@/lib/catalogue/csv";

describe("parseCsv", () => {
  it("parses headers and rows with quotes", () => {
    const csv = `name,sku,description\n"Widget, Pro",PRD-1,"Says ""hello"""\n`;
    const { headers, rows } = parseCsv(csv);
    expect(headers).toEqual(["name", "sku", "description"]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.name).toBe("Widget, Pro");
    expect(rows[0]?.sku).toBe("PRD-1");
    expect(rows[0]?.description).toBe('Says "hello"');
  });

  it("uniquifies empty and duplicate headers", () => {
    const { headers, rows } = parseCsv("Name,,Name\na,b,c\n");
    expect(headers).toEqual(["name", "column_2", "name_2"]);
    expect(rows[0]?.name).toBe("a");
    expect(rows[0]?.column_2).toBe("b");
    expect(rows[0]?.name_2).toBe("c");
  });
});

describe("toCsv", () => {
  it("round-trips simple rows", () => {
    const csv = toCsv([...PRODUCT_CSV_HEADERS], [
      {
        name: "A",
        sku: "PRD-A",
        description: "",
        type: "stocked",
        category: "Electronics",
        tracking_policy: "none",
        sellable: true,
        purchasable: true,
      },
    ]);
    const { rows } = parseCsv(csv);
    expect(rows[0]?.name).toBe("A");
    expect(rows[0]?.sku).toBe("PRD-A");
    expect(rows[0]?.category).toBe("Electronics");
  });
});
