import { createHash, randomBytes } from "node:crypto";
import { Prisma, type InventoryImportRowStatus } from "@prisma/client";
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
import {
  computeImportFingerprint,
  importRowKey,
  isImportPayloadExpired,
  payloadExpiresAtFrom,
  type CanonicalImportPayload,
} from "@/lib/inventory/import-fingerprint";
import { prisma } from "@/server/db/client";
import { canInStore } from "@/server/tenancy/store-access";
import {
  assertStockInAllowed,
  initializeOpeningStockInTx,
  receiveStockInTx,
} from "@/server/inventory/inventory-commands";
import { InventoryError } from "@/server/inventory/inventory-errors";
import { isOpeningStockUniqueViolation } from "@/server/inventory/opening-stock-exclusivity";

export const MAX_INVENTORY_IMPORT_ROWS = 500;

export const inventoryImportBodySchema = z.object({
  csvText: z.string().min(1).max(2_000_000),
  storeId: z.string().min(1),
  mapping: inventoryColumnMappingSchema.optional(),
  /** Default mode when row/mode column omitted or blank — opening | receipt */
  defaultMode: z.enum(["opening", "receipt"]).default("opening"),
  /**
   * Optional destination when the sheet has no warehouse column (or blank cells).
   * Verified against active warehouses in this store. Ignored when a row
   * explicitly names a warehouse. Required for multi-warehouse stores without
   * a warehouse column (single active warehouse is auto-selected server-side).
   */
  defaultWarehouseId: z.string().min(1).optional(),
  /**
   * Client-generated stable submission key (D-G23-4). Required for durable
   * batch create/retry. Retained across network retries of the same attempt.
   */
  submissionKey: z.string().min(8).max(128),
});

export type ImportWarehouseContext = {
  warehouses: Array<{ id: string; name: string; code: string | null }>;
  defaultWarehouseId: string | null;
  defaultWarehouseText: string | null;
  singleEligible: boolean;
};

/**
 * Resolve a verified default stock area for import fill.
 * - preferredId must belong to this store and be active (else 400).
 * - Else exactly one active warehouse → that warehouse.
 * - Else no default (warehouse column / explicit pick required).
 */
export async function resolveImportWarehouseContext(
  storeId: string,
  preferredId?: string | null,
): Promise<
  | { ok: true; context: ImportWarehouseContext }
  | { ok: false; status: 400; error: string }
> {
  const warehouses = await prisma.warehouse.findMany({
    where: { storeId, status: "active" },
    select: { id: true, name: true, code: true },
    orderBy: [{ type: "asc" }, { name: "asc" }],
  });

  const list = warehouses.map((w) => ({
    id: w.id,
    name: w.name,
    code: w.code,
  }));

  if (preferredId) {
    const hit = list.find((w) => w.id === preferredId);
    if (!hit) {
      return {
        ok: false,
        status: 400,
        error:
          "Selected stock area is not available for this store (missing or inactive).",
      };
    }
    return {
      ok: true,
      context: {
        warehouses: list,
        defaultWarehouseId: hit.id,
        defaultWarehouseText: hit.name,
        singleEligible: list.length === 1,
      },
    };
  }

  if (list.length === 1) {
    const only = list[0]!;
    return {
      ok: true,
      context: {
        warehouses: list,
        defaultWarehouseId: only.id,
        defaultWarehouseText: only.name,
        singleEligible: true,
      },
    };
  }

  return {
    ok: true,
    context: {
      warehouses: list,
      defaultWarehouseId: null,
      defaultWarehouseText: null,
      singleEligible: false,
    },
  };
}

export const inventoryImportResumeSchema = z.object({
  batchId: z.string().min(1),
  storeId: z.string().min(1),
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
      status: "POSTED";
      rowKey: string;
    }
  | {
      row: number;
      ok: false;
      error: string;
      code?: string | undefined;
      status: Exclude<InventoryImportRowStatus, "POSTED">;
      rowKey: string;
      retryable: boolean;
    };

type BatchWithRows = Prisma.InventoryImportBatchGetPayload<{
  include: { rows: true };
}>;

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
  results: InventoryImportRowResult[];
};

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

async function authorizeWrite(actor: PolicyUser, storeId: string) {
  if (!(await canInStore(actor, "stock.write", storeId))) {
    return { ok: false as const, status: 403 as const, error: "Forbidden" };
  }
  return { ok: true as const };
}

type ResolvedRefs = {
  warehouseId: string;
  skuId: string;
};

async function resolveRowRefs(
  storeId: string,
  row: Pick<NormalizedInventoryRow, "warehouse" | "sku">,
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<
  | { ok: true; refs: ResolvedRefs }
  | { ok: false; error: string; code: string }
> {
  const warehouses = await db.warehouse.findMany({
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

  const store = await db.store.findUnique({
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

  const sku = await db.sku.findFirst({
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

  const config = await db.productStoreConfiguration.findUnique({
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
  input: Omit<InventoryImportBody, "submissionKey"> & {
    submissionKey?: string;
  },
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
      warehouseContext: ImportWarehouseContext;
    }
  | { ok: false; status: 403 | 400; error: string }
> {
  const auth = await authorizeWrite(actor, input.storeId);
  if (!auth.ok) return auth;

  const wh = await resolveImportWarehouseContext(
    input.storeId,
    input.defaultWarehouseId ?? null,
  );
  if (!wh.ok) return wh;

  const { headers, rows: sourceRows } = parseCsv(input.csvText);
  if (headers.length === 0) {
    return { ok: false, status: 400, error: "CSV has no header row." };
  }

  const mapping = resolveMapping(
    headers,
    input.mapping as InventoryColumnMapping | undefined,
  );
  const requiredMissing = requiredInventoryFieldsMissing(mapping, {
    warehouseRequired: !wh.context.defaultWarehouseText,
  });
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
      warehouseContext: wh.context,
    };
  }

  const normalized = normalizeInventoryCsvRows(sourceRows, mapping, 2, {
    defaultMode: input.defaultMode,
    defaultWarehouseText: wh.context.defaultWarehouseText,
  });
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
      warehouseContext: wh.context,
    };
  }

  return {
    ok: true,
    headers,
    mapping,
    requiredMissing,
    rowCount: sourceRows.length,
    tooManyRows,
    sampleRows: normalized.rows.slice(0, 10),
    warnings: normalized.warnings,
    duplicateKeys: normalized.duplicateKeys,
    normalizeError: null,
    warehouseContext: wh.context,
  };
}

const TERMINAL_ROW_STATUSES: InventoryImportRowStatus[] = [
  "POSTED",
  "INVALID",
  "FAILED_BUSINESS",
];

const RETRYABLE_ROW_STATUSES: InventoryImportRowStatus[] = [
  "PENDING",
  "FAILED_RETRYABLE",
];

function deriveBatchStatus(
  rows: Array<{ status: InventoryImportRowStatus }>,
): "STAGED" | "PARTIAL" | "COMPLETED" {
  if (rows.length === 0) return "COMPLETED";
  const allTerminal = rows.every((r) =>
    TERMINAL_ROW_STATUSES.includes(r.status),
  );
  if (allTerminal) return "COMPLETED";
  const anyPosted = rows.some((r) => r.status === "POSTED");
  if (anyPosted) return "PARTIAL";
  const anyProgress = rows.some((r) => r.status !== "PENDING");
  if (anyProgress) return "PARTIAL";
  return "STAGED";
}

function isPrismaUniqueViolation(e: unknown): boolean {
  return (
    typeof e === "object" &&
    e !== null &&
    "code" in e &&
    (e as { code?: string }).code === "P2002"
  );
}

function isTransientDbError(e: unknown): boolean {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError)) return false;
  return (
    e.code === "P2034" || // write conflict / deadlock
    e.code === "P2028" // transaction API error / timeout class
  );
}

function rowToResult(row: {
  sourceRowNumber: number;
  rowKey: string;
  status: InventoryImportRowStatus;
  warehouseId: string | null;
  skuId: string | null;
  quantityAfter: Prisma.Decimal | number | null;
  movementId: string | null;
  mode: "opening" | "receipt";
  errorCode: string | null;
  errorMessage: string | null;
}): InventoryImportRowResult {
  if (row.status === "POSTED" && row.movementId && row.warehouseId && row.skuId) {
    return {
      row: row.sourceRowNumber,
      ok: true,
      warehouseId: row.warehouseId,
      skuId: row.skuId,
      quantityAfter: Number(row.quantityAfter ?? 0),
      mode: row.mode,
      movementId: row.movementId,
      status: "POSTED",
      rowKey: row.rowKey,
    };
  }
  const status: Exclude<InventoryImportRowStatus, "POSTED"> =
    row.status === "POSTED" ? "FAILED_RETRYABLE" : row.status;
  return {
    row: row.sourceRowNumber,
    ok: false as const,
    error: row.errorMessage ?? "Row not posted.",
    ...(row.errorCode ? { code: row.errorCode } : {}),
    status,
    rowKey: row.rowKey,
    retryable: RETRYABLE_ROW_STATUSES.includes(status),
  };
}

async function findDuplicateContentWarning(input: {
  organizationId: string;
  storeId: string;
  fingerprint: string;
  excludeBatchId: string;
}): Promise<DuplicateContentWarning | null> {
  const previous = await prisma.inventoryImportBatch.findFirst({
    where: {
      organizationId: input.organizationId,
      storeId: input.storeId,
      fingerprint: input.fingerprint,
      id: { not: input.excludeBatchId },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true, fingerprint: true },
  });
  if (!previous) return null;
  return {
    previousBatchId: previous.id,
    previousCreatedAt: previous.createdAt.toISOString(),
    fingerprint: previous.fingerprint,
  };
}

async function loadAuthorizedBatch(
  actor: PolicyUser,
  storeId: string,
  batchId: string,
) {
  const auth = await authorizeWrite(actor, storeId);
  if (!auth.ok) return auth;

  const batch = await prisma.inventoryImportBatch.findFirst({
    where: { id: batchId, storeId },
    include: { rows: { orderBy: { sourceRowNumber: "asc" } } },
  });
  if (!batch) {
    return {
      ok: false as const,
      status: 404 as const,
      error: "Import batch not found.",
      code: "IMPORT_BATCH_NOT_FOUND",
    };
  }
  return { ok: true as const, batch };
}

/**
 * Apply unfinished-payload expiry (D-G23-5). Does not delete movements or
 * posted-row evidence. Purges canonical payload JSON so expired unfinished
 * batches cannot resume posting.
 */
async function applyExpiryIfNeeded(
  batch: BatchWithRows,
  now = new Date(),
): Promise<{
  batch: BatchWithRows;
  expired: boolean;
  resumable: boolean;
}> {
  if (batch.status === "COMPLETED") {
    return { batch, expired: false, resumable: false };
  }
  if (batch.status === "EXPIRED" || batch.payloadPurgedAt) {
    return { batch, expired: true, resumable: false };
  }
  if (!isImportPayloadExpired(batch.payloadExpiresAt, now)) {
    return { batch, expired: false, resumable: true };
  }

  const hasUnresolved = batch.rows.some((r) =>
    RETRYABLE_ROW_STATUSES.includes(r.status),
  );
  if (
    !hasUnresolved &&
    batch.rows.every((r) => TERMINAL_ROW_STATUSES.includes(r.status))
  ) {
    // All terminal but status lag — finalize without purge requirement.
    const updated = await prisma.inventoryImportBatch.update({
      where: { id: batch.id },
      data: {
        status: "COMPLETED",
        completedAt: batch.completedAt ?? now,
      },
      include: { rows: { orderBy: { sourceRowNumber: "asc" } } },
    });
    return { batch: updated, expired: false, resumable: false };
  }

  const updated = await prisma.inventoryImportBatch.update({
    where: { id: batch.id },
    data: {
      status: "EXPIRED",
      canonicalPayloadJson: Prisma.JsonNull,
      payloadPurgedAt: now,
    },
    include: { rows: { orderBy: { sourceRowNumber: "asc" } } },
  });
  return { batch: updated, expired: true, resumable: false };
}

async function recalculateBatchStatus(batchId: string) {
  const rows = await prisma.inventoryImportRow.findMany({
    where: { batchId },
    select: { status: true },
  });
  const status = deriveBatchStatus(rows);
  return prisma.inventoryImportBatch.update({
    where: { id: batchId },
    data: {
      status,
      completedAt: status === "COMPLETED" ? new Date() : null,
    },
    include: { rows: { orderBy: { sourceRowNumber: "asc" } } },
  });
}

async function postOneImportRow(input: {
  actor: PolicyUser;
  batchId: string;
  storeId: string;
  organizationId: string;
  fingerprint: string;
  rowId: string;
}): Promise<void> {
  try {
    await prisma.$transaction(
      async (tx) => {
        const batch = await tx.inventoryImportBatch.findFirst({
          where: { id: input.batchId, storeId: input.storeId },
        });
        if (!batch) {
          throw new InventoryError(
            "IMPORT_BATCH_NOT_FOUND",
            "Import batch not found.",
            404,
          );
        }
        if (batch.fingerprint !== input.fingerprint) {
          throw new InventoryError(
            "IMPORT_FINGERPRINT_CONFLICT",
            "Import payload fingerprint conflict for this batch.",
            409,
          );
        }
        if (batch.status === "EXPIRED" || batch.payloadPurgedAt) {
          throw new InventoryError(
            "IMPORT_BATCH_EXPIRED",
            "This import batch has expired and can no longer resume posting.",
            409,
          );
        }

        const locked = await tx.$queryRaw<
          Array<{
            id: string;
            status: InventoryImportRowStatus;
            warehouseId: string | null;
            skuId: string | null;
            quantity: Prisma.Decimal;
            mode: "opening" | "receipt";
            notes: string | null;
            rowKey: string;
            movementId: string | null;
          }>
        >`
          SELECT id, status, "warehouseId", "skuId", quantity, mode, notes, "rowKey", "movementId"
          FROM "InventoryImportRow"
          WHERE id = ${input.rowId}
          FOR UPDATE
        `;
        const row = locked[0];
        if (!row) {
          throw new InventoryError(
            "IMPORT_BATCH_NOT_FOUND",
            "Import row not found.",
            404,
          );
        }
        if (row.status === "POSTED") {
          return;
        }
        if (
          row.status === "INVALID" ||
          row.status === "FAILED_BUSINESS"
        ) {
          return;
        }
        if (!row.warehouseId || !row.skuId) {
          await tx.inventoryImportRow.update({
            where: { id: row.id },
            data: {
              status: "INVALID",
              errorCode: "SKU_NOT_FOUND",
              errorMessage:
                "Warehouse or SKU could not be resolved for this row.",
            },
          });
          return;
        }

        const qty = Number(row.quantity);
        const referenceType = "inventory_import";
        const referenceId = input.batchId;

        try {
          const applied =
            row.mode === "receipt"
              ? await (async () => {
                  await assertStockInAllowed(tx, row.warehouseId!, row.skuId!);
                  return receiveStockInTx(tx, {
                    warehouseId: row.warehouseId!,
                    skuId: row.skuId!,
                    quantity: qty,
                    notes: row.notes,
                    referenceType,
                    referenceId,
                    createdById: input.actor.id,
                  });
                })()
              : await initializeOpeningStockInTx(tx, {
                  warehouseId: row.warehouseId!,
                  skuId: row.skuId!,
                  quantity: qty,
                  notes: row.notes,
                  referenceType,
                  referenceId,
                  createdById: input.actor.id,
                });

          await tx.inventoryImportRow.update({
            where: { id: row.id },
            data: {
              status: "POSTED",
              movementId: applied.movementId,
              quantityAfter: applied.quantityAfter,
              postedAt: new Date(),
              errorCode: null,
              errorMessage: null,
            },
          });
        } catch (e) {
          if (isOpeningStockUniqueViolation(e)) {
            await tx.inventoryImportRow.update({
              where: { id: row.id },
              data: {
                status: "FAILED_BUSINESS",
                errorCode: "OPENING_ALREADY_SET",
                errorMessage:
                  "Opening stock has already been established for this warehouse and SKU. Use a receipt import or another adjustment path for additional quantity.",
              },
            });
            return;
          }
          if (e instanceof InventoryError) {
            // Domain / gate failures are terminal for this row (not auto-retried).
            await tx.inventoryImportRow.update({
              where: { id: row.id },
              data: {
                status: "FAILED_BUSINESS",
                errorCode: e.code,
                errorMessage: e.message,
              },
            });
            return;
          }
          throw e;
        }
      },
      { maxWait: 20_000, timeout: 20_000 },
    );
  } catch (e) {
    if (e instanceof InventoryError) {
      if (
        e.code === "IMPORT_FINGERPRINT_CONFLICT" ||
        e.code === "IMPORT_BATCH_EXPIRED" ||
        e.code === "IMPORT_BATCH_NOT_FOUND"
      ) {
        throw e;
      }
    }
    const message =
      e instanceof Error ? e.message : "Transient failure posting import row.";
    await prisma.inventoryImportRow.updateMany({
      where: {
        id: input.rowId,
        status: { in: ["PENDING", "FAILED_RETRYABLE"] },
      },
      data: {
        status: "FAILED_RETRYABLE",
        errorCode: isTransientDbError(e) ? "TRANSIENT_DB" : "POST_FAILED",
        errorMessage: message.slice(0, 500),
      },
    });
  }
}

async function processEligibleRows(input: {
  actor: PolicyUser;
  batchId: string;
  storeId: string;
  organizationId: string;
  fingerprint: string;
}) {
  await prisma.inventoryImportBatch.update({
    where: { id: input.batchId },
    data: {
      status: "PROCESSING",
      processingStartedAt: new Date(),
    },
  });

  const eligible = await prisma.inventoryImportRow.findMany({
    where: {
      batchId: input.batchId,
      status: { in: RETRYABLE_ROW_STATUSES },
    },
    orderBy: { sourceRowNumber: "asc" },
    select: { id: true },
  });

  for (const row of eligible) {
    await postOneImportRow({
      actor: input.actor,
      batchId: input.batchId,
      storeId: input.storeId,
      organizationId: input.organizationId,
      fingerprint: input.fingerprint,
      rowId: row.id,
    });
  }

  return recalculateBatchStatus(input.batchId);
}

function buildReport(input: {
  batch: {
    id: string;
    submissionKey: string;
    fingerprint: string;
    status: string;
    rows: Array<{
      sourceRowNumber: number;
      rowKey: string;
      status: InventoryImportRowStatus;
      warehouseId: string | null;
      skuId: string | null;
      quantityAfter: Prisma.Decimal | number | null;
      movementId: string | null;
      mode: "opening" | "receipt";
      errorCode: string | null;
      errorMessage: string | null;
    }>;
  };
  expired: boolean;
  duplicateContentWarning: DuplicateContentWarning | null;
}): InventoryImportReport {
  const results = input.batch.rows.map(rowToResult);
  const succeeded = results.filter((r) => r.ok).length;
  const pending = input.batch.rows.filter((r) =>
    RETRYABLE_ROW_STATUSES.includes(r.status),
  ).length;
  const failed = results.length - succeeded - pending;
  return {
    total: results.length,
    succeeded,
    failed,
    pending,
    batchId: input.batch.id,
    submissionKey: input.batch.submissionKey,
    fingerprint: input.batch.fingerprint,
    batchStatus: input.batch.status,
    expired: input.expired,
    duplicateContentWarning: input.duplicateContentWarning,
    results,
  };
}

async function createBatchWithRows(input: {
  actor: PolicyUser;
  storeId: string;
  organizationId: string;
  submissionKey: string;
  defaultMode: "opening" | "receipt";
  mapping: InventoryColumnMapping;
  fingerprint: string;
  canonical: CanonicalImportPayload;
  rows: Array<NormalizedInventoryRow & { mode: "opening" | "receipt" }>;
}) {
  const now = new Date();
  const expiresAt = payloadExpiresAtFrom(now);

  const prepared = [];
  for (const row of input.rows) {
    const mode = row.mode;
    const rowKey = importRowKey(row.warehouse, row.sku);
    const refs = await resolveRowRefs(input.storeId, row);
    if (!refs.ok) {
      prepared.push({
        organizationId: input.organizationId,
        storeId: input.storeId,
        rowKey,
        sourceRowNumber: row.row,
        warehouseText: row.warehouse,
        skuText: row.sku,
        quantity: new Prisma.Decimal(row.quantity),
        mode,
        notes: row.notes ?? null,
        warehouseId: null as string | null,
        skuId: null as string | null,
        status: "INVALID" as const,
        errorCode: refs.code,
        errorMessage: refs.error,
      });
      continue;
    }
    prepared.push({
      organizationId: input.organizationId,
      storeId: input.storeId,
      rowKey,
      sourceRowNumber: row.row,
      warehouseText: row.warehouse,
      skuText: row.sku,
      quantity: new Prisma.Decimal(row.quantity),
      mode,
      notes: row.notes ?? null,
      warehouseId: refs.refs.warehouseId,
      skuId: refs.refs.skuId,
      status: "PENDING" as const,
      errorCode: null as string | null,
      errorMessage: null as string | null,
    });
  }

  try {
    const created = await prisma.inventoryImportBatch.create({
      data: {
        organizationId: input.organizationId,
        storeId: input.storeId,
        createdById: input.actor.id,
        submissionKey: input.submissionKey,
        defaultMode: input.defaultMode,
        fingerprint: input.fingerprint,
        status: "STAGED",
        canonicalPayloadJson: input.canonical as unknown as Prisma.InputJsonValue,
        mappingJson: input.mapping as unknown as Prisma.InputJsonValue,
        payloadExpiresAt: expiresAt,
        rows: { create: prepared },
      },
      include: { rows: { orderBy: { sourceRowNumber: "asc" } } },
    });
    return { ok: true as const, batch: created };
  } catch (e) {
    if (!isPrismaUniqueViolation(e)) throw e;
    const existing = (await prisma.inventoryImportBatch.findUnique({
      where: {
        storeId_submissionKey: {
          storeId: input.storeId,
          submissionKey: input.submissionKey,
        },
      },
      include: { rows: { orderBy: { sourceRowNumber: "asc" } } },
    })) as BatchWithRows | null;
    if (!existing) throw e;
    if (existing.fingerprint !== input.fingerprint) {
      return {
        ok: false as const,
        status: 409 as const,
        error:
          "This submission key was already used with a different import payload.",
        code: "IMPORT_FINGERPRINT_CONFLICT" as const,
      };
    }
    return { ok: true as const, batch: existing };
  }
}

/**
 * Commit or create+process an inventory import (G23).
 * Client must supply a stable submissionKey retained across retries.
 */
export async function commitInventoryImport(
  actor: PolicyUser,
  input: InventoryImportBody,
): Promise<
  | { ok: true; report: InventoryImportReport }
  | {
      ok: false;
      status: 403 | 400 | 404 | 409 | 422;
      error: string;
      code?: string;
    }
> {
  const auth = await authorizeWrite(actor, input.storeId);
  if (!auth.ok) return auth;

  const store = await prisma.store.findUnique({
    where: { id: input.storeId },
    select: { id: true, organizationId: true },
  });
  if (!store) {
    return { ok: false, status: 400, error: "Store not found." };
  }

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

  const wh = await resolveImportWarehouseContext(
    input.storeId,
    input.defaultWarehouseId ?? null,
  );
  if (!wh.ok) {
    return { ok: false, status: wh.status, error: wh.error };
  }

  const mapping = resolveMapping(
    headers,
    input.mapping as InventoryColumnMapping | undefined,
  );
  const missing = requiredInventoryFieldsMissing(mapping, {
    warehouseRequired: !wh.context.defaultWarehouseText,
  });
  if (missing.length > 0) {
    return {
      ok: false,
      status: 400,
      error: `Map required columns: ${missing.join(", ")}.`,
    };
  }

  const normalized = normalizeInventoryCsvRows(sourceRows, mapping, 2, {
    defaultMode: input.defaultMode,
    defaultWarehouseText: wh.context.defaultWarehouseText,
  });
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

  const rowsWithMode = normalized.rows;

  const { fingerprint, canonical } = computeImportFingerprint({
    storeId: input.storeId,
    defaultMode: input.defaultMode,
    mapping,
    rows: rowsWithMode,
  });

  // Recover existing batch on submission-key retry (lost HTTP / timeout).
  const existingByKey = await prisma.inventoryImportBatch.findUnique({
    where: {
      storeId_submissionKey: {
        storeId: input.storeId,
        submissionKey: input.submissionKey,
      },
    },
    include: { rows: { orderBy: { sourceRowNumber: "asc" } } },
  });

  let batch;
  let duplicateContentWarning: DuplicateContentWarning | null = null;

  if (existingByKey) {
    if (existingByKey.fingerprint !== fingerprint) {
      return {
        ok: false,
        status: 409,
        error:
          "This submission key was already used with a different import payload.",
        code: "IMPORT_FINGERPRINT_CONFLICT",
      };
    }
    batch = existingByKey;
  } else {
    const created = await createBatchWithRows({
      actor,
      storeId: store.id,
      organizationId: store.organizationId,
      submissionKey: input.submissionKey,
      defaultMode: input.defaultMode,
      mapping,
      fingerprint,
      canonical,
      rows: rowsWithMode,
    });
    if (!created.ok) {
      return {
        ok: false,
        status: created.status,
        error: created.error,
        code: created.code,
      };
    }
    batch = created.batch;
    duplicateContentWarning = await findDuplicateContentWarning({
      organizationId: store.organizationId,
      storeId: store.id,
      fingerprint,
      excludeBatchId: batch.id,
    });
  }

  const expiry = await applyExpiryIfNeeded(batch);
  batch = expiry.batch;

  if (expiry.expired) {
    return {
      ok: true,
      report: buildReport({
        batch,
        expired: true,
        duplicateContentWarning,
      }),
    };
  }

  batch = await processEligibleRows({
    actor,
    batchId: batch.id,
    storeId: store.id,
    organizationId: store.organizationId,
    fingerprint: batch.fingerprint,
  });

  if (!duplicateContentWarning) {
    duplicateContentWarning = await findDuplicateContentWarning({
      organizationId: store.organizationId,
      storeId: store.id,
      fingerprint: batch.fingerprint,
      excludeBatchId: batch.id,
    });
  }

  return {
    ok: true,
    report: buildReport({
      batch,
      expired: false,
      duplicateContentWarning,
    }),
  };
}

/** Resume posting eligible rows for an existing batch (by server batchId). */
export async function resumeInventoryImport(
  actor: PolicyUser,
  input: { storeId: string; batchId: string },
): Promise<
  | { ok: true; report: InventoryImportReport }
  | {
      ok: false;
      status: 403 | 404 | 409;
      error: string;
      code?: string;
    }
> {
  const loaded = await loadAuthorizedBatch(actor, input.storeId, input.batchId);
  if (!loaded.ok) return loaded;

  const expiry = await applyExpiryIfNeeded(loaded.batch);
  if (expiry.expired) {
    return {
      ok: false,
      status: 409,
      error:
        "This import batch has expired (unfinished payload retention is 30 days) and can no longer resume. Posted stock was not reversed.",
      code: "IMPORT_BATCH_EXPIRED",
    };
  }

  const batch = await processEligibleRows({
    actor,
    batchId: expiry.batch.id,
    storeId: expiry.batch.storeId,
    organizationId: expiry.batch.organizationId,
    fingerprint: expiry.batch.fingerprint,
  });

  return {
    ok: true,
    report: buildReport({
      batch,
      expired: false,
      duplicateContentWarning: null,
    }),
  };
}

/** Fetch durable batch outcomes for UI recovery. */
export async function getInventoryImportBatch(
  actor: PolicyUser,
  input: { storeId: string; batchId: string },
): Promise<
  | { ok: true; report: InventoryImportReport }
  | {
      ok: false;
      status: 403 | 404;
      error: string;
      code?: string;
    }
> {
  const loaded = await loadAuthorizedBatch(actor, input.storeId, input.batchId);
  if (!loaded.ok) return loaded;

  const expiry = await applyExpiryIfNeeded(loaded.batch);
  return {
    ok: true,
    report: buildReport({
      batch: expiry.batch,
      expired: expiry.expired,
      duplicateContentWarning: null,
    }),
  };
}

/** Client helper: generate a cryptographically strong submission key. */
export function createInventoryImportSubmissionKey(): string {
  return `invsub_${Date.now().toString(36)}_${randomBytes(12).toString("hex")}`;
}

/** Deterministic helper for tests — hash seed into a key-shaped string. */
export function submissionKeyFromSeed(seed: string): string {
  return `invsub_${createHash("sha256").update(seed).digest("hex").slice(0, 24)}`;
}
