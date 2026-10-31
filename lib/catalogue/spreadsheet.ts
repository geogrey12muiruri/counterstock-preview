import * as XLSX from "xlsx";
import { parseCsv } from "@/lib/catalogue/csv";

export const MAX_SPREADSHEET_BYTES = 5_000_000;

const SPREADSHEET_EXT = /\.(xlsx|xls|xlsm|xlsb)$/i;

export function isSpreadsheetFilename(name: string): boolean {
  return SPREADSHEET_EXT.test(name);
}

export function isCsvFilename(name: string): boolean {
  return /\.(csv|txt)$/i.test(name) || name.toLowerCase().endsWith(".tsv");
}

export type SpreadsheetParseResult =
  | {
      ok: true;
      csvText: string;
      sheetName: string;
      sheetNames: string[];
      headers: string[];
      rowCount: number;
    }
  | { ok: false; error: string };

/**
 * Convert a workbook sheet to CSV text using the same header normalization
 * as catalogue CSV import (via parseCsv).
 */
export function spreadsheetBufferToCsv(
  buffer: ArrayBuffer | Buffer,
  opts?: { sheetName?: string | undefined },
): SpreadsheetParseResult {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, {
      type: "buffer",
      cellDates: true,
      dense: false,
    });
  } catch {
    return {
      ok: false,
      error: "Could not read spreadsheet. Use .xlsx or .xls.",
    };
  }

  const sheetNames = workbook.SheetNames.filter(Boolean);
  if (sheetNames.length === 0) {
    return { ok: false, error: "Workbook has no sheets." };
  }

  const requested = opts?.sheetName?.trim();
  const sheetName =
    requested && sheetNames.includes(requested)
      ? requested
      : (sheetNames[0] as string);

  if (requested && !sheetNames.includes(requested)) {
    return {
      ok: false,
      error: `Sheet "${requested}" not found. Available: ${sheetNames.join(", ")}.`,
    };
  }

  const worksheet = workbook.Sheets[sheetName];
  if (!worksheet) {
    return { ok: false, error: `Sheet "${sheetName}" is empty or missing.` };
  }

  const csvText = XLSX.utils.sheet_to_csv(worksheet, {
    blankrows: false,
  });

  if (!csvText.trim()) {
    return { ok: false, error: `Sheet "${sheetName}" has no data.` };
  }

  const { headers, rows } = parseCsv(csvText);
  if (headers.length === 0) {
    return { ok: false, error: `Sheet "${sheetName}" has no header row.` };
  }

  return {
    ok: true,
    csvText,
    sheetName,
    sheetNames,
    headers,
    rowCount: rows.length,
  };
}

export function detectImportKind(
  filename: string,
  mime?: string | null,
): "csv" | "spreadsheet" | "unknown" {
  if (isSpreadsheetFilename(filename)) return "spreadsheet";
  if (isCsvFilename(filename)) return "csv";
  const m = (mime ?? "").toLowerCase();
  if (
    m.includes("spreadsheet") ||
    m.includes("excel") ||
    m === "application/vnd.ms-excel" ||
    m ===
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ) {
    return "spreadsheet";
  }
  if (m.includes("csv") || m === "text/plain" || m === "text/tab-separated-values") {
    return "csv";
  }
  return "unknown";
}
