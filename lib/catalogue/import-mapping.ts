import { z } from "zod";
import { PRODUCT_CSV_HEADERS, parseCsv, toCsv } from "@/lib/catalogue/csv";

export { PRODUCT_CSV_HEADERS };

export type CanonicalProductField = (typeof PRODUCT_CSV_HEADERS)[number];

/** Target field → source CSV header (already normalized by parseCsv). */
export type ColumnMapping = Partial<
  Record<CanonicalProductField, string | null>
>;

/** Per-field value aliases: raw (any case) → canonical string. */
export type ValueAliasMaps = Partial<
  Record<CanonicalProductField, Record<string, string>>
>;

export type ImportMapping = {
  columns: ColumnMapping;
  valueAliases?: ValueAliasMaps | undefined;
};

export const importMappingSchema = z.object({
  columns: z
    .record(z.string(), z.string().nullable())
    .transform((raw) => {
      const columns: ColumnMapping = {};
      for (const field of PRODUCT_CSV_HEADERS) {
        const v = raw[field];
        columns[field] = v === undefined ? null : v;
      }
      return columns;
    }),
  valueAliases: z
    .record(z.string(), z.record(z.string(), z.string()))
    .optional(),
});

export type ImportMappingParsed = z.infer<typeof importMappingSchema>;

export type FieldSuggestion = {
  field: CanonicalProductField;
  sourceHeader: string | null;
  confidence: "exact" | "alias" | "none";
  reason: string;
};

export type MappingSuggestion = {
  mapping: ImportMapping;
  suggestions: FieldSuggestion[];
  requiredMissing: CanonicalProductField[];
};

export const CANONICAL_FIELD_META: Record<
  CanonicalProductField,
  { label: string; required: boolean; aliases: string[] }
> = {
  name: {
    label: "Name",
    required: true,
    aliases: [
      "product_name",
      "item_name",
      "title",
      "product",
      "item",
      "description_name",
      "artikelnaam",
      "nom",
      "particulars",
      "item_description",
      "item_details",
      "description_of_item",
      "description_of_goods",
      "name_of_item",
      "items",
      "products",
      "goods",
      "material",
      "material_name",
      "article_name",
    ],
  },
  sku: {
    label: "SKU",
    required: false,
    aliases: [
      "sku_code",
      "item_code",
      "product_code",
      "product_sku",
      "code",
      "article",
      "article_code",
      "item_number",
      "item_no",
      "part_number",
      "pn",
    ],
  },
  description: {
    label: "Description",
    required: false,
    aliases: ["desc", "details", "notes", "long_description", "product_description"],
  },
  type: {
    label: "Type",
    required: false,
    aliases: ["product_type", "item_type", "stock_type"],
  },
  category: {
    label: "Category",
    required: false,
    aliases: [
      "category_name",
      "categories",
      "product_category",
      "group",
      "product_group",
      "dept",
      "department",
    ],
  },
  tracking_policy: {
    label: "Tracking policy",
    required: false,
    aliases: [
      "tracking",
      "track_by",
      "lot_serial",
      "inventory_tracking",
      "traceability",
    ],
  },
  sellable: {
    label: "Sellable",
    required: false,
    aliases: ["can_sell", "for_sale", "sales", "is_sellable", "sell"],
  },
  purchasable: {
    label: "Purchasable",
    required: false,
    aliases: ["can_buy", "for_purchase", "purchasing", "is_purchasable", "buy"],
  },
};

const BUILTIN_VALUE_ALIASES: ValueAliasMaps = {
  type: {
    stocked: "stocked",
    stock: "stocked",
    inventory: "stocked",
    physical: "stocked",
    "non_stocked": "non_stocked",
    "non-stocked": "non_stocked",
    nonstocked: "non_stocked",
    service: "non_stocked",
    digital: "non_stocked",
  },
  tracking_policy: {
    none: "none",
    no: "none",
    "n/a": "none",
    na: "none",
    lot: "lot",
    batch: "lot",
    lots: "lot",
    serial: "serial",
    sn: "serial",
    "serial_number": "serial",
  },
  sellable: {
    true: "true",
    false: "false",
    "1": "true",
    "0": "false",
    yes: "true",
    no: "false",
    y: "true",
    n: "false",
  },
  purchasable: {
    true: "true",
    false: "false",
    "1": "true",
    "0": "false",
    yes: "true",
    no: "false",
    y: "true",
    n: "false",
  },
};

function scoreHeader(
  field: CanonicalProductField,
  header: string,
): { confidence: "exact" | "alias" | "none"; reason: string } {
  if (header === field) {
    return { confidence: "exact", reason: "Exact canonical column" };
  }
  const meta = CANONICAL_FIELD_META[field];
  if (meta.aliases.includes(header)) {
    return { confidence: "alias", reason: `Known alias for ${meta.label}` };
  }
  // soft contains (e.g. product_sku_code → sku)
  if (field !== "name" && header.includes(field)) {
    return { confidence: "alias", reason: `Header contains "${field}"` };
  }
  return { confidence: "none", reason: "No match" };
}

const LETTER = /\p{L}/u;
const NUMERIC_OR_DATE = /^[\d\s.,/:%+-]+$/;

/**
 * Picks the column that most looks like product names: mostly text values
 * (not numbers/dates), reasonably long, and filled in on most sample rows.
 */
export function guessNameColumn(
  headers: string[],
  sampleRows: Record<string, string>[],
  exclude: Set<string> = new Set(),
): string | null {
  if (sampleRows.length === 0) return null;
  let best: { header: string; score: number } | null = null;

  for (const header of headers) {
    if (exclude.has(header)) continue;
    const values = sampleRows
      .map((row) => (row[header] ?? "").trim())
      .filter((v) => v !== "");
    if (values.length < Math.ceil(sampleRows.length / 2)) continue;

    const texty = values.filter(
      (v) => LETTER.test(v) && !NUMERIC_OR_DATE.test(v),
    );
    const textShare = texty.length / values.length;
    if (textShare < 0.6) continue;

    const avgLength =
      texty.reduce((sum, v) => sum + v.length, 0) / Math.max(texty.length, 1);
    if (avgLength < 3) continue;

    const distinct = new Set(texty.map((v) => v.toLowerCase())).size;
    const distinctShare = distinct / Math.max(texty.length, 1);
    if (distinctShare < 0.5) continue;

    const fill = values.length / sampleRows.length;
    const score = textShare * fill * distinctShare * Math.min(avgLength, 40);
    if (!best || score > best.score) best = { header, score };
  }

  return best?.header ?? null;
}

/**
 * Rules-based column mapping. Assigns each source header to at most one field
 * (highest confidence first; required fields preferred on ties). When no
 * header matches Name, falls back to the column whose sample values look most
 * like product names.
 */
export function suggestColumnMapping(
  headers: string[],
  sampleRows: Record<string, string>[] = [],
): MappingSuggestion {
  const uniqueHeaders = [...new Set(headers.filter(Boolean))];
  const used = new Set<string>();
  const columns: ColumnMapping = {};
  const suggestions: FieldSuggestion[] = [];

  type Cand = {
    field: CanonicalProductField;
    header: string;
    confidence: "exact" | "alias";
    reason: string;
    required: boolean;
  };

  const candidates: Cand[] = [];
  for (const field of PRODUCT_CSV_HEADERS) {
    for (const header of uniqueHeaders) {
      const scored = scoreHeader(field, header);
      if (scored.confidence === "none") continue;
      candidates.push({
        field,
        header,
        confidence: scored.confidence,
        reason: scored.reason,
        required: CANONICAL_FIELD_META[field].required,
      });
    }
  }

  candidates.sort((a, b) => {
    const conf = (c: Cand) => (c.confidence === "exact" ? 0 : 1);
    if (conf(a) !== conf(b)) return conf(a) - conf(b);
    if (a.required !== b.required) return a.required ? -1 : 1;
    return a.field.localeCompare(b.field);
  });

  const assignedFields = new Set<CanonicalProductField>();
  for (const c of candidates) {
    if (assignedFields.has(c.field) || used.has(c.header)) continue;
    assignedFields.add(c.field);
    used.add(c.header);
    columns[c.field] = c.header;
    suggestions.push({
      field: c.field,
      sourceHeader: c.header,
      confidence: c.confidence,
      reason: c.reason,
    });
  }

  if (!assignedFields.has("name")) {
    const guessed = guessNameColumn(uniqueHeaders, sampleRows, used);
    if (guessed) {
      assignedFields.add("name");
      used.add(guessed);
      columns.name = guessed;
      suggestions.push({
        field: "name",
        sourceHeader: guessed,
        confidence: "alias",
        reason: "Guessed from sample values",
      });
    }
  }

  for (const field of PRODUCT_CSV_HEADERS) {
    if (assignedFields.has(field)) continue;
    columns[field] = null;
    suggestions.push({
      field,
      sourceHeader: null,
      confidence: "none",
      reason: "Unmapped — pick a column or leave blank",
    });
  }

  const requiredMissing = PRODUCT_CSV_HEADERS.filter(
    (f) => CANONICAL_FIELD_META[f].required && !columns[f],
  );

  return {
    mapping: { columns },
    suggestions,
    requiredMissing,
  };
}

function resolveValue(
  field: CanonicalProductField,
  raw: string,
  mapping: ImportMapping,
): string {
  if (raw === "") return "";
  const key = raw.trim().toLowerCase();
  const custom = mapping.valueAliases?.[field]?.[key]
    ?? mapping.valueAliases?.[field]?.[raw.trim()];
  if (custom !== undefined) return custom;

  const builtin = BUILTIN_VALUE_ALIASES[field]?.[key];
  if (builtin !== undefined) return builtin;

  return raw.trim();
}

export function applyImportMapping(
  sourceHeaders: string[],
  sourceRows: Record<string, string>[],
  mapping: ImportMapping,
): {
  ok: true;
  headers: CanonicalProductField[];
  rows: Record<string, string>[];
  csvText: string;
  warnings: string[];
  /** Rows with an empty name — skipped at import (spacer / subtotal rows). */
  blankNameRows: number;
} | { ok: false; error: string } {
  const nameSource = mapping.columns.name;
  if (!nameSource) {
    return {
      ok: false,
      error: 'Mapping must include a source column for "name".',
    };
  }
  if (!sourceHeaders.includes(nameSource)) {
    return {
      ok: false,
      error: `Mapped name column "${nameSource}" is not in the file headers.`,
    };
  }

  const warnings: string[] = [];
  const usedSources = new Set<string>();
  for (const field of PRODUCT_CSV_HEADERS) {
    const src = mapping.columns[field];
    if (!src) continue;
    if (!sourceHeaders.includes(src)) {
      return {
        ok: false,
        error: `Mapped column "${src}" for ${field} is not in the file headers.`,
      };
    }
    if (usedSources.has(src)) {
      warnings.push(
        `Source column "${src}" is mapped to more than one field; last write wins per cell independently.`,
      );
    }
    usedSources.add(src);
  }

  const rows: Record<string, string>[] = sourceRows.map((raw) => {
    const out: Record<string, string> = {};
    for (const field of PRODUCT_CSV_HEADERS) {
      const src = mapping.columns[field];
      if (!src) {
        out[field] = "";
        continue;
      }
      out[field] = resolveValue(field, raw[src] ?? "", mapping);
    }
    return out;
  });

  const blankNameRows = rows.filter((r) => !r.name?.trim()).length;
  if (blankNameRows > 0) {
    warnings.push(
      `${blankNameRows} row${blankNameRows === 1 ? " has" : "s have"} no name and will be skipped.`,
    );
  }

  const headers = [...PRODUCT_CSV_HEADERS];
  const csvText = toCsv(headers, rows);
  return { ok: true, headers, rows, csvText, warnings, blankNameRows };
}

export function normalizeCsvWithMapping(
  csvText: string,
  mapping: ImportMapping,
): ReturnType<typeof applyImportMapping> {
  const { headers, rows } = parseCsv(csvText);
  if (headers.length === 0) {
    return { ok: false, error: "CSV is empty." };
  }
  return applyImportMapping(headers, rows, mapping);
}

/** Identity mapping when file already uses canonical headers. */
export function identityMappingFromHeaders(
  headers: string[],
): ImportMapping {
  const columns: ColumnMapping = {};
  for (const field of PRODUCT_CSV_HEADERS) {
    columns[field] = headers.includes(field) ? field : null;
  }
  return { columns };
}
