/**
 * Client API + types for inventory spreadsheet import (UI layer only).
 * Server domain remains in `server/inventory/inventory-import-service.ts`.
 */

import type { InventoryColumnMapping } from "@/lib/inventory/import-columns";

export type InventoryImportWarehouseContext = {
  warehouses: Array<{ id: string; name: string; code: string | null }>;
  defaultWarehouseId: string | null;
  defaultWarehouseText: string | null;
  singleEligible: boolean;
};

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
  warehouseContext?: InventoryImportWarehouseContext;
  csvText?: string;
  sheetName?: string;
  sheetNames?: string[];
  filename?: string;
  error?: string;
};

export type InventoryImportRowClientResult =
  | {
      row: number;
      ok: true;
      status: "POSTED";
      mode: "opening" | "receipt";
      movementId: string;
      rowKey: string;
    }
  | {
      row: number;
      ok: false;
      error?: string;
      code?: string;
      status: string;
      rowKey: string;
      retryable: boolean;
    };

export type DuplicateContentWarning = {
  previousBatchId: string;
  previousCreatedAt: string;
  fingerprint: string;
};

export type InventoryImportReport = {
  total: number;
  succeeded: number;
  failed: number;
  pending: number;
  batchId: string;
  submissionKey: string;
  fingerprint: string;
  batchStatus: string;
  expired: boolean;
  duplicateContentWarning: DuplicateContentWarning | null;
  results: InventoryImportRowClientResult[];
};

export type InventoryImportDefaultMode = "opening" | "receipt";

/** Client-owned submission key for G23 retry identity (D-G23-4). */
export function createInventoryImportSubmissionKey(): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "")
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  return `invsub_${Date.now().toString(36)}_${rand}`;
}

export async function previewInventoryImport(input: {
  file: File;
  storeId: string;
  defaultMode: InventoryImportDefaultMode;
  sheetName?: string;
  mapping?: InventoryColumnMapping;
  defaultWarehouseId?: string | null;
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
  if (input.defaultWarehouseId) {
    form.set("defaultWarehouseId", input.defaultWarehouseId);
  }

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
  submissionKey: string;
  defaultWarehouseId?: string | null;
}): Promise<
  | { ok: true; report: InventoryImportReport }
  | { ok: false; error: string; code?: string; report?: InventoryImportReport }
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
        submissionKey: input.submissionKey,
        ...(input.defaultWarehouseId
          ? { defaultWarehouseId: input.defaultWarehouseId }
          : {}),
      }),
    });
    const data = (await res.json()) as {
      error?: string;
      code?: string;
      report?: InventoryImportReport;
    };
    if (!res.ok) {
      const failure: {
        ok: false;
        error: string;
        code?: string;
        report?: InventoryImportReport;
      } = {
        ok: false,
        error: data.error ?? "Import failed.",
      };
      if (data.code) failure.code = data.code;
      if (data.report) failure.report = data.report;
      return failure;
    }
    if (!data.report) {
      return { ok: false, error: "Import succeeded without a durable report." };
    }
    return { ok: true, report: data.report };
  } catch {
    return { ok: false, error: "Network error during import." };
  }
}

export async function resumeInventoryImport(input: {
  storeId: string;
  batchId: string;
}): Promise<
  | { ok: true; report: InventoryImportReport }
  | { ok: false; error: string; code?: string }
> {
  try {
    const res = await fetch(
      `/api/inventory/import/batches/${encodeURIComponent(input.batchId)}/commit`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storeId: input.storeId }),
      },
    );
    const data = (await res.json()) as {
      error?: string;
      code?: string;
      report?: InventoryImportReport;
    };
    if (!res.ok) {
      const failure: { ok: false; error: string; code?: string } = {
        ok: false,
        error: data.error ?? "Resume failed.",
      };
      if (data.code) failure.code = data.code;
      return failure;
    }
    if (!data.report) {
      return { ok: false, error: "Resume succeeded without a report." };
    }
    return { ok: true, report: data.report };
  } catch {
    return { ok: false, error: "Network error during resume." };
  }
}

export async function getInventoryImportBatch(input: {
  storeId: string;
  batchId: string;
}): Promise<
  | { ok: true; report: InventoryImportReport }
  | { ok: false; error: string }
> {
  try {
    const res = await fetch(
      `/api/inventory/import/batches/${encodeURIComponent(input.batchId)}?storeId=${encodeURIComponent(input.storeId)}`,
    );
    const data = (await res.json()) as {
      error?: string;
      report?: InventoryImportReport;
    };
    if (!res.ok) {
      return { ok: false, error: data.error ?? "Could not load import batch." };
    }
    if (!data.report) {
      return { ok: false, error: "Batch response missing report." };
    }
    return { ok: true, report: data.report };
  } catch {
    return { ok: false, error: "Network error loading import batch." };
  }
}
