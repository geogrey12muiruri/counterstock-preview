/**
 * Client API + types for inventory spreadsheet import (UI layer only).
 * Server domain remains in `server/inventory/inventory-import-service.ts`.
 */

import type { InventoryColumnMapping } from "@/lib/inventory/import-columns";

export type InventoryImportPreviewResponse = {
  headers: string[];
  mapping: InventoryColumnMapping;
  requiredMissing: string[];
  rowCount: number;
  tooManyRows: boolean;
  sampleRows: Array<{
    row: number;
    warehouse: string;
    sku: string;
    quantity: number;
    notes?: string;
    mode: "opening" | "receipt";
  }>;
  warnings: string[];
  duplicateKeys: string[];
  normalizeError: string | null;
  csvText?: string;
  sheetName?: string;
  sheetNames?: string[];
  filename?: string;
  error?: string;
};

export type InventoryImportReport = {
  total: number;
  succeeded: number;
  failed: number;
  results: Array<{ row: number; ok: boolean; error?: string }>;
};

export type InventoryImportDefaultMode = "opening" | "receipt";

export async function previewInventoryImport(input: {
  file: File;
  storeId: string;
  defaultMode: InventoryImportDefaultMode;
  sheetName?: string;
  mapping?: InventoryColumnMapping;
}): Promise<
  | { ok: true; data: InventoryImportPreviewResponse }
  | { ok: false; error: string }
> {
  const form = new FormData();
  form.set("file", input.file);
  form.set("storeId", input.storeId);
  form.set("defaultMode", input.defaultMode);
  if (input.sheetName) form.set("sheetName", input.sheetName);
  if (input.mapping) form.set("mapping", JSON.stringify(input.mapping));

  try {
    const res = await fetch("/api/inventory/import/preview", {
      method: "POST",
      body: form,
    });
    const data = (await res.json()) as InventoryImportPreviewResponse;
    if (!res.ok) {
      return { ok: false, error: data.error ?? "Could not read file." };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Network error during preview." };
  }
}

export async function commitInventoryImport(input: {
  csvText: string;
  storeId: string;
  mapping: InventoryColumnMapping;
  defaultMode: InventoryImportDefaultMode;
}): Promise<
  | { ok: true; report?: InventoryImportReport }
  | { ok: false; error: string }
> {
  try {
    const res = await fetch("/api/inventory/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        csvText: input.csvText,
        storeId: input.storeId,
        mapping: input.mapping,
        defaultMode: input.defaultMode,
      }),
    });
    const data = (await res.json()) as {
      error?: string;
      report?: InventoryImportReport;
    };
    if (!res.ok) {
      return { ok: false, error: data.error ?? "Import failed." };
    }
    if (data.report) return { ok: true, report: data.report };
    return { ok: true };
  } catch {
    return { ok: false, error: "Network error during import." };
  }
}
