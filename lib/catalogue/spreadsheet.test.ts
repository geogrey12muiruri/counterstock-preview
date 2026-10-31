import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  spreadsheetBufferToCsv,
  isSpreadsheetFilename,
  detectImportKind,
} from "@/lib/catalogue/spreadsheet";
import { parseCsv } from "@/lib/catalogue/csv";

function makeXlsxBuffer(
  sheets: Record<string, string[][]>,
): Buffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

describe("spreadsheetBufferToCsv", () => {
  it("converts first sheet with header normalization", () => {
    const buf = makeXlsxBuffer({
      Catalogue: [
        ["Product Name", "Item Code", "For Sale"],
        ["Widget A", "SKU-1", "Yes"],
      ],
    });
    const result = spreadsheetBufferToCsv(buf);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sheetName).toBe("Catalogue");
    expect(result.headers).toEqual(["product_name", "item_code", "for_sale"]);
    const { rows } = parseCsv(result.csvText);
    expect(rows[0]?.product_name).toBe("Widget A");
    expect(rows[0]?.item_code).toBe("SKU-1");
  });

  it("selects a named sheet", () => {
    const buf = makeXlsxBuffer({
      Ignore: [["a"], ["1"]],
      Products: [
        ["name", "sku"],
        ["Demo", "PRD-1"],
      ],
    });
    const result = spreadsheetBufferToCsv(buf, { sheetName: "Products" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sheetNames).toEqual(["Ignore", "Products"]);
    const { rows } = parseCsv(result.csvText);
    expect(rows[0]?.name).toBe("Demo");
  });

  it("errors on missing sheet", () => {
    const buf = makeXlsxBuffer({ Only: [["name"], ["x"]] });
    const result = spreadsheetBufferToCsv(buf, { sheetName: "Nope" });
    expect(result.ok).toBe(false);
  });
});

describe("detectImportKind", () => {
  it("detects extensions", () => {
    expect(isSpreadsheetFilename("a.XLSX")).toBe(true);
    expect(detectImportKind("products.csv")).toBe("csv");
    expect(detectImportKind("stock.xlsx")).toBe("spreadsheet");
  });
});
