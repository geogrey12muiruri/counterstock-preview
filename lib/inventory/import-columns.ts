import { z } from "zod";

/** Canonical inventory import columns (Phase 3B). */
export const INVENTORY_IMPORT_FIELDS = [
  "warehouse",
  "sku",
  "quantity",
  "notes",
  "mode",
] as const;

export type InventoryImportField = (typeof INVENTORY_IMPORT_FIELDS)[number];

export const INVENTORY_IMPORT_FIELD_META: Record<
  InventoryImportField,
  { label: string; required: boolean; help: string }
> = {
  warehouse: {
    label: "Warehouse",
    required: true,
    help: "Column with warehouse name or code (e.g. Main warehouse).",
  },
  sku: {
    label: "SKU",
    required: true,
    help: "Column with the product SKU code from the catalogue.",
  },
  quantity: {
    label: "Quantity",
    required: true,
    help: "Whole number greater than zero to put on hand.",
  },
  notes: {
    label: "Notes",
    required: false,
    help: "Optional comment stored on the stock movement.",
  },
  mode: {
    label: "Mode",
    required: false,
    help: "Optional: opening or receipt. If blank, uses Row mode above.",
  },
};

const HEADER_ALIASES: Record<InventoryImportField, string[]> = {
  warehouse: [
    "warehouse",
    "warehouse_name",
    "warehouse_code",
    "location",
    "location_name",
    "wh",
    "store_location",
    "depot",
  ],
  sku: [
    "sku",
    "sku_code",
    "product_sku",
    "item_sku",
    "item_code",
    "product_code",
    "code",
    "barcode",
  ],
  quantity: [
    "quantity",
    "qty",
    "qty_on_hand",
    "quantity_on_hand",
    "on_hand",
    "stock",
    "stock_qty",
    "amount",
    "count",
  ],
  notes: ["notes", "note", "comment", "comments", "remark", "remarks"],
  mode: ["mode", "type", "movement", "import_mode", "txn_type"],
};

export type InventoryColumnMapping = {
  warehouse?: string | undefined;
  sku?: string | undefined;
  quantity?: string | undefined;
  notes?: string | undefined;
  mode?: string | undefined;
};

export const inventoryColumnMappingSchema = z
  .object({
    warehouse: z.string().min(1).optional(),
    sku: z.string().min(1).optional(),
    quantity: z.string().min(1).optional(),
    notes: z.string().min(1).optional(),
    mode: z.string().min(1).optional(),
  })
  .strict();

export function suggestInventoryColumnMapping(
  headers: string[],
): InventoryColumnMapping {
  const normalized = headers.map((h) =>
    h.trim().toLowerCase().replace(/\s+/g, "_"),
  );
  const mapping: InventoryColumnMapping = {};
  const used = new Set<number>();

  for (const field of INVENTORY_IMPORT_FIELDS) {
    const aliases = HEADER_ALIASES[field];
    // Exact alias match first
    let found = -1;
    for (let i = 0; i < normalized.length; i++) {
      if (used.has(i)) continue;
      if (aliases.includes(normalized[i]!)) {
        found = i;
        break;
      }
    }
    // Fuzzy: header contains alias or alias contains header
    if (found < 0) {
      for (let i = 0; i < normalized.length; i++) {
        if (used.has(i)) continue;
        const h = normalized[i]!;
        if (
          aliases.some(
            (a) => h === a || h.includes(a) || a.includes(h),
          )
        ) {
          found = i;
          break;
        }
      }
    }
    if (found >= 0) {
      used.add(found);
      mapping[field] = headers[found]!;
    }
  }
  return mapping;
}

export function requiredInventoryFieldsMissing(
  mapping: InventoryColumnMapping,
): InventoryImportField[] {
  return (["warehouse", "sku", "quantity"] as const).filter(
    (f) => !mapping[f],
  );
}

export type NormalizedInventoryRow = {
  row: number;
  warehouse: string;
  sku: string;
  quantity: number;
  notes?: string;
  mode: "opening" | "receipt";
};

export type NormalizeInventoryResult =
  | {
      ok: true;
      rows: NormalizedInventoryRow[];
      warnings: string[];
      duplicateKeys: string[];
    }
  | { ok: false; error: string };

/**
 * Map source CSV rows → canonical inventory rows.
 * Rejects duplicate warehouse+sku keys in-file (Phase 3B policy).
 */
export function normalizeInventoryCsvRows(
  sourceRows: Record<string, string>[],
  mapping: InventoryColumnMapping,
  headerOffset = 2,
): NormalizeInventoryResult {
  const missing = requiredInventoryFieldsMissing(mapping);
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Map required columns: ${missing.join(", ")}.`,
    };
  }

  const rows: NormalizedInventoryRow[] = [];
  const warnings: string[] = [];
  const seen = new Map<string, number>();
  const duplicateKeys: string[] = [];

  for (let i = 0; i < sourceRows.length; i++) {
    const src = sourceRows[i]!;
    const rowNum = i + headerOffset;
    const warehouse = (src[mapping.warehouse!] ?? "").trim();
    const sku = (src[mapping.sku!] ?? "").trim();
    const qtyRaw = (src[mapping.quantity!] ?? "").trim();
    const notesRaw = mapping.notes
      ? (src[mapping.notes] ?? "").trim()
      : "";
    const modeRaw = mapping.mode
      ? (src[mapping.mode] ?? "").trim().toLowerCase()
      : "opening";

    if (!warehouse && !sku && !qtyRaw) {
      continue;
    }

    if (!warehouse || !sku || !qtyRaw) {
      warnings.push(`Row ${rowNum}: missing warehouse, sku, or quantity.`);
      continue;
    }

    const quantity = Number(qtyRaw);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      warnings.push(
        `Row ${rowNum}: quantity must be an integer greater than 0 (got "${qtyRaw}").`,
      );
      continue;
    }

    let mode: "opening" | "receipt" = "opening";
    if (modeRaw === "" || modeRaw === "opening" || modeRaw === "open") {
      mode = "opening";
    } else if (modeRaw === "receipt" || modeRaw === "receive") {
      mode = "receipt";
    } else {
      warnings.push(
        `Row ${rowNum}: invalid mode "${modeRaw}" (use opening or receipt).`,
      );
      continue;
    }

    const key = `${warehouse.toLowerCase()}::${sku.toLowerCase()}`;
    if (seen.has(key)) {
      duplicateKeys.push(key);
      warnings.push(
        `Row ${rowNum}: duplicate warehouse+sku with row ${seen.get(key)} — file rejected at commit.`,
      );
      continue;
    }
    seen.set(key, rowNum);

    rows.push({
      row: rowNum,
      warehouse,
      sku,
      quantity,
      mode,
      ...(notesRaw ? { notes: notesRaw } : {}),
    });
  }

  return { ok: true, rows, warnings, duplicateKeys };
}

export const INVENTORY_CSV_HEADERS = [
  "warehouse",
  "sku",
  "quantity",
  "notes",
  "mode",
] as const;

export const INVENTORY_CSV_TEMPLATE = `${INVENTORY_CSV_HEADERS.join(",")}
Main warehouse,PRD-DEMO-HEADPHONES,100,Initial count,opening
Main warehouse,PRD-ACTRAPID-100IU-10ML-HUMAN,50,,receipt
`;
