import { describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/catalogue/csv";
import {
  applyImportMapping,
  normalizeCsvWithMapping,
  suggestColumnMapping,
} from "@/lib/catalogue/import-mapping";

describe("suggestColumnMapping", () => {
  it("maps canonical headers exactly", () => {
    const s = suggestColumnMapping([
      "name",
      "sku",
      "description",
      "type",
      "category",
      "tracking_policy",
      "sellable",
      "purchasable",
    ]);
    expect(s.requiredMissing).toEqual([]);
    expect(s.mapping.columns.name).toBe("name");
    expect(s.mapping.columns.sku).toBe("sku");
  });

  it("maps client aliases", () => {
    const s = suggestColumnMapping([
      "product_name",
      "item_code",
      "product_category",
      "can_sell",
    ]);
    expect(s.mapping.columns.name).toBe("product_name");
    expect(s.mapping.columns.sku).toBe("item_code");
    expect(s.mapping.columns.category).toBe("product_category");
    expect(s.mapping.columns.sellable).toBe("can_sell");
    expect(s.requiredMissing).toEqual([]);
  });

  it("maps common stock-list name headers", () => {
    expect(suggestColumnMapping(["particulars"]).mapping.columns.name).toBe(
      "particulars",
    );
    const s = suggestColumnMapping(["item_description", "qty"]);
    expect(s.mapping.columns.name).toBe("item_description");
    expect(s.mapping.columns.description).toBeNull();
  });

  it("guesses the name column from sample values when headers are unknown", () => {
    const csv = `,Stuff,Qty On Hand,Expiry
1,ATROPINE INJ 1ML,34,Apr-25
2,BUPIVACAINE PLAIN INJ 5ML,74,Dec-25
3,CALCIUM GLUCONATE INJ 10ML,20,Feb-25
`;
    const { headers, rows } = parseCsv(csv);
    const s = suggestColumnMapping(headers, rows);
    expect(s.mapping.columns.name).toBe("stuff");
    expect(s.requiredMissing).toEqual([]);
  });

  it("does not guess a name column from numbers or dates", () => {
    const { headers, rows } = parseCsv(`a,b\n1,2026-01-01\n2,2026-02-01\n`);
    expect(suggestColumnMapping(headers, rows).mapping.columns.name).toBeNull();
  });

  it("does not assign one source to two fields", () => {
    const s = suggestColumnMapping(["code"]);
    const used = Object.values(s.mapping.columns).filter(Boolean);
    expect(new Set(used).size).toBe(used.length);
  });
});

describe("applyImportMapping", () => {
  it("normalizes aliases and value synonyms", () => {
    const csv = `Product Name,Item Code,Stock Type,Track By,For Sale
Widget A,SKU-1,Inventory,Batch,Yes
`;
    const { headers, rows } = parseCsv(csv);
    const suggestion = suggestColumnMapping(headers);
    expect(suggestion.mapping.columns.type).toBe("stock_type");
    expect(suggestion.mapping.columns.tracking_policy).toBe("track_by");
    expect(suggestion.mapping.columns.sellable).toBe("for_sale");

    const applied = applyImportMapping(headers, rows, suggestion.mapping);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.rows[0]?.name).toBe("Widget A");
    expect(applied.rows[0]?.sku).toBe("SKU-1");
    expect(applied.rows[0]?.type).toBe("stocked");
    expect(applied.rows[0]?.tracking_policy).toBe("lot");
    expect(applied.rows[0]?.sellable).toBe("true");
  });

  it("counts rows without a name so import can skip them", () => {
    const result = normalizeCsvWithMapping("item,qty\nWidget,1\n,2\n,\n", {
      columns: { name: "item" },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toHaveLength(3);
    expect(result.blankNameRows).toBe(2);
    expect(result.warnings.some((w) => w.includes("2 rows have no name"))).toBe(
      true,
    );
  });

  it("requires name mapping", () => {
    const result = normalizeCsvWithMapping("sku\nA\n", {
      columns: { name: null, sku: "sku" },
    });
    expect(result.ok).toBe(false);
  });

  it("produces canonical csv for import", () => {
    const raw = `Item Name,SKU Code
Demo,PRD-DEMO
`;
    const { headers, rows } = parseCsv(raw);
    const mapping = {
      columns: {
        name: "item_name",
        sku: "sku_code",
        description: null,
        type: null,
        category: null,
        tracking_policy: null,
        sellable: null,
        purchasable: null,
      },
    };
    const applied = applyImportMapping(headers, rows, mapping);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    const reparsed = parseCsv(applied.csvText);
    expect(reparsed.headers[0]).toBe("name");
    expect(reparsed.rows[0]?.name).toBe("Demo");
    expect(reparsed.rows[0]?.sku).toBe("PRD-DEMO");
  });
});
