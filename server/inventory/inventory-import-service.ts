import { z } from "zod";
import type { PolicyUser } from "@/lib/rbac";
import { parseCsv } from "@/lib/catalogue/csv";
import {
  inventoryColumnMappingSchema,
  normalizeInventoryCsvRows,
  requiredInventoryFieldsMissing,
  suggestInventoryColumnMapping,
  type InventoryColumnMapping,
  type NormalizedInventoryRow,
} from "@/lib/inventory/import-columns";
import { prisma } from "@/server/db/client";
import { canInStore } from "@/server/tenancy/store-access";
import {
  initializeOpeningStock,
  receiveStock,
} from "@/server/inventory/inventory-commands";

export const MAX_INVENTORY_IMPORT_ROWS = 500;

export const inventoryImportBodySchema = z.object({
  csvText: z.string().min(1).max(2_000_000),
  storeId: z.string().min(1),
  mapping: inventoryColumnMappingSchema.optional(),
  /** Default mode when row/mode column omitted — opening | receipt */
  defaultMode: z.enum(["opening", "receipt"]).default("opening"),
});

export type InventoryImportBody = z.infer<typeof inventoryImportBodySchema>;

export type InventoryImportRowResult =
  | {
      row: number;
      ok: true;
      warehouseId: string;
      skuId: string;
      quantityAfter: number;
      mode: "opening" | "receipt";
      movementId: string;
    }
  | { row: number; ok: false; error: string; code?: string };

export type InventoryImportReport = {
  total: number;
  succeeded: number;
  failed: number;
  batchId: string;
  results: InventoryImportRowResult[];
};

function createBatchId(): string {
  return `invimp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

async function authorizeWrite(actor: PolicyUser, storeId: string) {
  if (!(await canInStore(actor, "stock.write", storeId))) {
    return { ok: false as const, status: 403 as const, error: "Forbidden" };
  }
  return { ok: true as const };
}

function resolveMapping(
  headers: string[],
  mapping?: InventoryColumnMapping,
): InventoryColumnMapping {
  if (mapping && Object.keys(mapping).length > 0) {
    const cleaned: InventoryColumnMapping = {};
    for (const key of [
      "warehouse",
      "sku",
      "quantity",
      "notes",
      "mode",
    ] as const) {
      const v = mapping[key];
      if (typeof v === "string" && v.length > 0) cleaned[key] = v;
    }
    return cleaned;
  }
  return suggestInventoryColumnMapping(headers);
}

type ResolvedRefs = {
  warehouseId: string;
  skuId: string;
};

async function resolveRowRefs(
  storeId: string,
  row: NormalizedInventoryRow,
): Promise<
  | { ok: true; refs: ResolvedRefs }
  | { ok: false; error: string; code: string }
> {
  const warehouses = await prisma.warehouse.findMany({
    where: { storeId },
    select: { id: true, name: true, code: true, status: true },
  });

  const whKey = row.warehouse.toLowerCase();
  const warehouse = warehouses.find(
    (w) =>
      w.name.toLowerCase() === whKey ||
      (w.code != null && w.code.toLowerCase() === whKey),
  );
  if (!warehouse) {
    return {
      ok: false,
      error: `Warehouse "${row.warehouse}" not found in this store.`,
      code: "WAREHOUSE_NOT_FOUND",
    };
  }
  if (warehouse.status !== "active") {
    return {
      ok: false,
      error: `Warehouse "${row.warehouse}" is inactive.`,
      code: "WAREHOUSE_INACTIVE",
    };
  }

  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: { organizationId: true },
  });
  if (!store) {
    return {
      ok: false,
      error: "Store not found.",
      code: "STORE_NOT_FOUND",
    };
  }

  const sku = await prisma.sku.findFirst({
    where: {
      organizationId: store.organizationId,
      code: { equals: row.sku, mode: "insensitive" },
    },
    select: {
      id: true,
      productId: true,
      product: {
        select: { type: true, status: true },
      },
    },
  });
  if (!sku) {
    return {
      ok: false,
      error: `SKU "${row.sku}" not found.`,
      code: "SKU_NOT_FOUND",
    };
  }

  const config = await prisma.productStoreConfiguration.findUnique({
    where: {
      productId_storeId: { productId: sku.productId, storeId },
    },
    select: { enabled: true },
  });
  if (!config?.enabled) {
    return {
      ok: false,
      error: `SKU "${row.sku}" is not enabled for this store.`,
      code: "SKU_NOT_ENABLED",
    };
  }

  return {
    ok: true,
    refs: { warehouseId: warehouse.id, skuId: sku.id },
  };
}

export async function previewInventoryImport(
  actor: PolicyUser,
  input: InventoryImportBody,
): Promise<
  | {
      ok: true;
      headers: string[];
      mapping: InventoryColumnMapping;
      requiredMissing: string[];
      rowCount: number;
      tooManyRows: boolean;
      sampleRows: NormalizedInventoryRow[];
      warnings: string[];
      duplicateKeys: string[];
      normalizeError: string | null;
    }
  | { ok: false; status: 403 | 400; error: string }
> {
  const auth = await authorizeWrite(actor, input.storeId);
  if (!auth.ok) return auth;

  const { headers, rows: sourceRows } = parseCsv(input.csvText);
  if (headers.length === 0) {
    return { ok: false, status: 400, error: "CSV has no header row." };
  }

  const mapping = resolveMapping(
    headers,
    input.mapping as InventoryColumnMapping | undefined,
  );
  const requiredMissing = requiredInventoryFieldsMissing(mapping);
  const tooManyRows = sourceRows.length > MAX_INVENTORY_IMPORT_ROWS;

  if (requiredMissing.length > 0) {
    return {
      ok: true,
      headers,
      mapping,
      requiredMissing,
      rowCount: sourceRows.length,
      tooManyRows,
      sampleRows: [],
      warnings: [],
      duplicateKeys: [],
      normalizeError: `Map required columns: ${requiredMissing.join(", ")}.`,
    };
  }

  const normalized = normalizeInventoryCsvRows(sourceRows, mapping);
  if (!normalized.ok) {
    return {
      ok: true,
      headers,
      mapping,
      requiredMissing,
      rowCount: sourceRows.length,
      tooManyRows,
      sampleRows: [],
      warnings: [],
      duplicateKeys: [],
      normalizeError: normalized.error,
    };
  }

  const withDefaultMode = normalized.rows.map((r) => ({
    ...r,
    mode: r.mode ?? input.defaultMode,
  }));

  return {
    ok: true,
    headers,
    mapping,
    requiredMissing,
    rowCount: sourceRows.length,
    tooManyRows,
    sampleRows: withDefaultMode.slice(0, 10),
    warnings: normalized.warnings,
    duplicateKeys: normalized.duplicateKeys,
    normalizeError: null,
  };
}

export async function commitInventoryImport(
  actor: PolicyUser,
  input: InventoryImportBody,
): Promise<
  | { ok: true; report: InventoryImportReport }
  | { ok: false; status: 403 | 400 | 422; error: string }
> {
  const auth = await authorizeWrite(actor, input.storeId);
  if (!auth.ok) return auth;

  const { headers, rows: sourceRows } = parseCsv(input.csvText);
  if (headers.length === 0) {
    return { ok: false, status: 400, error: "CSV has no header row." };
  }
  if (sourceRows.length > MAX_INVENTORY_IMPORT_ROWS) {
    return {
      ok: false,
      status: 400,
      error: `Too many rows (max ${MAX_INVENTORY_IMPORT_ROWS}).`,
    };
  }

  const mapping = resolveMapping(
    headers,
    input.mapping as InventoryColumnMapping | undefined,
  );
  const missing = requiredInventoryFieldsMissing(mapping);
  if (missing.length > 0) {
    return {
      ok: false,
      status: 400,
      error: `Map required columns: ${missing.join(", ")}.`,
    };
  }

  const normalized = normalizeInventoryCsvRows(sourceRows, mapping);
  if (!normalized.ok) {
    return { ok: false, status: 400, error: normalized.error };
  }

  if (normalized.duplicateKeys.length > 0) {
    return {
      ok: false,
      status: 422,
      error:
        "Duplicate warehouse+sku keys in file. Remove duplicates and re-upload.",
    };
  }

  if (normalized.rows.length === 0) {
    return {
      ok: false,
      status: 400,
      error:
        normalized.warnings[0] ??
        "No valid inventory rows to import after normalization.",
    };
  }

  const batchId = createBatchId();
  const results: InventoryImportRowResult[] = [];

  for (const row of normalized.rows) {
    const mode = row.mode ?? input.defaultMode;
    const refs = await resolveRowRefs(input.storeId, row);
    if (!refs.ok) {
      results.push({
        row: row.row,
        ok: false,
        error: refs.error,
        code: refs.code,
      });
      continue;
    }

    const commandInput = {
      warehouseId: refs.refs.warehouseId,
      skuId: refs.refs.skuId,
      quantity: row.quantity,
      ...(row.notes ? { notes: row.notes } : {}),
      referenceType: "inventory_import",
      referenceId: batchId,
    };

    const result =
      mode === "receipt"
        ? await receiveStock(actor, commandInput)
        : await initializeOpeningStock(actor, commandInput);
    if (!result.ok) {
      results.push({
        row: row.row,
        ok: false,
        error: result.error,
        code: result.code,
      });
      continue;
    }

    results.push({
      row: row.row,
      ok: true,
      warehouseId: result.warehouseId,
      skuId: result.skuId,
      quantityAfter: result.quantityAfter,
      mode,
      movementId: result.movementId,
    });
  }

  const succeeded = results.filter((r) => r.ok).length;
  return {
    ok: true,
    report: {
      total: results.length,
      succeeded,
      failed: results.length - succeeded,
      batchId,
      results,
    },
  };
}
