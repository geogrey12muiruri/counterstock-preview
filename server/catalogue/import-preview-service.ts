import { z } from "zod";
import type { PolicyUser } from "@/lib/rbac";
import { parseCsv } from "@/lib/catalogue/csv";
import {
  importMappingSchema,
  normalizeCsvWithMapping,
  type ImportMapping,
} from "@/lib/catalogue/import-mapping";
import { suggestImportMapping } from "@/server/catalogue/mapping-ai";
import { MAX_IMPORT_ROWS } from "@/server/catalogue/product-import-service";
import { resolveCatalogueContext } from "@/server/catalogue/catalogue-context";
import { catalogueFail } from "@/server/catalogue/catalogue-errors";

export const previewImportBodySchema = z.object({
  storeId: z.string().min(1),
  csvText: z.string().min(1).max(2_000_000),
  mapping: importMappingSchema.optional(),
  useAi: z.boolean().optional(),
  sheetName: z.string().optional(),
  sheetNames: z.array(z.string()).optional(),
  filename: z.string().optional(),
  kind: z.enum(["csv", "spreadsheet"]).optional(),
});

export async function previewCatalogueImport(
  actor: PolicyUser,
  input: z.infer<typeof previewImportBodySchema>,
) {
  const ctx = await resolveCatalogueContext(actor, {
    storeId: input.storeId,
    need: "catalog.write",
  });
  if (!ctx.ok) return ctx;

  const { headers, rows } = parseCsv(input.csvText);
  if (headers.length === 0) {
    return catalogueFail(400, "IMPORT_INVALID", "CSV is empty.");
  }

  const suggested = await suggestImportMapping({
    headers,
    sampleRows: rows.slice(0, 20),
    useAi: input.useAi,
  });

  let mapping: ImportMapping;
  if (input.mapping) {
    mapping = { columns: input.mapping.columns };
    if (input.mapping.valueAliases) {
      mapping.valueAliases = input.mapping.valueAliases;
    }
  } else {
    mapping = suggested.mapping;
  }

  const sheetMeta = {
    ...(input.sheetName ? { sheetName: input.sheetName } : {}),
    ...(input.sheetNames ? { sheetNames: input.sheetNames } : {}),
    ...(input.filename ? { filename: input.filename } : {}),
    ...(input.kind ? { kind: input.kind } : {}),
  };

  const normalized = normalizeCsvWithMapping(input.csvText, mapping);
  if (!normalized.ok) {
    return {
      ok: true as const,
      headers,
      sampleSourceRows: rows.slice(0, 5),
      rowCount: rows.length,
      suggested,
      mapping,
      normalized: null,
      normalizeError: normalized.error,
      tooManyRows: rows.length > MAX_IMPORT_ROWS,
      ...sheetMeta,
    };
  }

  return {
    ok: true as const,
    headers,
    sampleSourceRows: rows.slice(0, 5),
    rowCount: rows.length,
    suggested,
    mapping,
    normalized: {
      headers: normalized.headers,
      sampleRows: normalized.rows.filter((r) => r.name?.trim()).slice(0, 5),
      warnings: normalized.warnings,
      blankNameRows: normalized.blankNameRows,
    },
    normalizeError: null,
    tooManyRows: rows.length > MAX_IMPORT_ROWS,
    ...sheetMeta,
  };
}
