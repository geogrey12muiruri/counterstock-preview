import type { ColumnMapping, ImportMapping } from "@/lib/catalogue/import-mapping";

export type ImportReport = {
  total: number;
  succeeded: number;
  failed: number;
  skipped?: number;
  existing?: number;
  results: Array<
    | { row: number; ok: true; productId: string; skuCode: string; name: string }
    | { row: number; ok: false; error: string; name?: string }
  >;
};

export type MappingProfile = {
  id: string;
  name: string;
  mapping: ImportMapping;
};

export type PreviewResponse = {
  headers: string[];
  sampleSourceRows: Record<string, string>[];
  rowCount: number;
  csvText?: string;
  suggested: {
    mapping: ImportMapping;
    source: string;
    aiNote?: string;
    requiredMissing: string[];
  };
  mapping: ImportMapping;
  normalized: {
    headers: string[];
    sampleRows: Record<string, string>[];
    warnings: string[];
    blankNameRows?: number;
  } | null;
  normalizeError: string | null;
  tooManyRows: boolean;
  sheetName?: string;
  sheetNames?: string[];
  filename?: string;
  kind?: "csv" | "spreadsheet";
  error?: string;
};

export type ProductImportPhase = "upload" | "map" | "preview" | "report";

export type { ColumnMapping, ImportMapping };
