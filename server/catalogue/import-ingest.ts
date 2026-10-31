import { z } from "zod";
import { importMappingSchema } from "@/lib/catalogue/import-mapping";
import {
  detectImportKind,
  MAX_SPREADSHEET_BYTES,
  spreadsheetBufferToCsv,
} from "@/lib/catalogue/spreadsheet";

export type IngestedImportSource = {
  csvText: string;
  filename: string;
  kind: "csv" | "spreadsheet";
  sheetName?: string;
  sheetNames?: string[];
};

const boolFromForm = z
  .union([z.boolean(), z.literal("true"), z.literal("false"), z.literal("1"), z.literal("0")])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (typeof v === "boolean") return v;
    return v === "true" || v === "1";
  });

export const importFormOptionsSchema = z.object({
  sheetName: z.string().trim().min(1).optional(),
  useAi: boolFromForm,
  activate: boolFromForm,
  createMissingCategories: boolFromForm,
  storeId: z.string().min(1).optional(),
  enableForStore: boolFromForm,
  mappingJson: z.string().optional(),
});

export function parseMappingJson(
  raw: string | undefined,
):
  | { ok: true; mapping: z.infer<typeof importMappingSchema> | undefined }
  | { ok: false; error: string } {
  if (!raw || raw.trim() === "") return { ok: true, mapping: undefined };
  try {
    const json: unknown = JSON.parse(raw);
    const parsed = importMappingSchema.safeParse(json);
    if (!parsed.success) {
      return { ok: false, error: "Invalid mapping JSON." };
    }
    return { ok: true, mapping: parsed.data };
  } catch {
    return { ok: false, error: "mapping must be valid JSON." };
  }
}

/**
 * Turn an uploaded CSV or spreadsheet file into csvText for the import pipeline.
 */
export async function ingestImportFile(
  file: File,
  opts?: { sheetName?: string | undefined },
): Promise<
  | { ok: true; source: IngestedImportSource }
  | { ok: false; error: string }
> {
  if (file.size <= 0) {
    return { ok: false, error: "Uploaded file is empty." };
  }
  if (file.size > MAX_SPREADSHEET_BYTES) {
    return {
      ok: false,
      error: `File too large (max ${Math.floor(MAX_SPREADSHEET_BYTES / 1_000_000)}MB).`,
    };
  }

  const kind = detectImportKind(file.name, file.type);
  if (kind === "unknown") {
    return {
      ok: false,
      error: "Unsupported file type. Upload .csv, .xlsx, or .xls.",
    };
  }

  if (kind === "csv") {
    const csvText = await file.text();
    if (!csvText.trim()) {
      return { ok: false, error: "CSV file is empty." };
    }
    return {
      ok: true,
      source: {
        csvText,
        filename: file.name,
        kind: "csv",
      },
    };
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const parsed = spreadsheetBufferToCsv(buffer, {
    sheetName: opts?.sheetName,
  });
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }

  return {
    ok: true,
    source: {
      csvText: parsed.csvText,
      filename: file.name,
      kind: "spreadsheet",
      sheetName: parsed.sheetName,
      sheetNames: parsed.sheetNames,
    },
  };
}
