import { prisma } from "@/server/db/client";

/** StockMovement.referenceType stamped by inventory import commits. */
export const INVENTORY_IMPORT_REFERENCE_TYPE = "inventory_import";

export type InventoryReadinessSatisfiedBy =
  | "direct_opening"
  | "completed_import"
  | null;

/**
 * Milestone B — inventory ready (live derived; not persisted).
 *
 * Requires an active Main warehouse, ≥1 active product enabled for the store,
 * and ≥1 qualifying OPENING_STOCK on that Main for an eligible SKU via either:
 * - direct opening (movement not stamped as inventory_import), or
 * - COMPLETED import batch with a POSTED opening row whose movementId points
 *   at a verifying OPENING_STOCK on Main.
 *
 * PARTIAL / STAGED / PROCESSING / EXPIRED imports never qualify through import,
 * even if some rows already posted. Skip cookies are irrelevant here.
 */
export type InventoryReadinessAssessment = {
  storeId: string;
  ready: boolean;
  hasActiveMainWarehouse: boolean;
  hasEnabledActiveProduct: boolean;
  hasQualifyingOpeningStock: boolean;
  satisfiedBy: InventoryReadinessSatisfiedBy;
};

const eligibleSkuWhere = (storeId: string) => ({
  product: {
    status: "active" as const,
    storeConfigs: { some: { storeId, enabled: true } },
  },
});

/**
 * Shared Milestone B calculator. Callers must already enforce store tenancy.
 */
export async function assessInventoryReadiness(
  storeId: string,
): Promise<InventoryReadinessAssessment> {
  const [mainWarehouse, enabledProductCount] = await Promise.all([
    prisma.warehouse.findFirst({
      where: { storeId, type: "main", status: "active" },
      select: { id: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.productStoreConfiguration.count({
      where: {
        storeId,
        enabled: true,
        product: { status: "active" },
      },
    }),
  ]);

  const hasActiveMainWarehouse = mainWarehouse != null;
  const hasEnabledActiveProduct = enabledProductCount >= 1;

  if (!hasActiveMainWarehouse || !hasEnabledActiveProduct) {
    return {
      storeId,
      ready: false,
      hasActiveMainWarehouse,
      hasEnabledActiveProduct,
      hasQualifyingOpeningStock: false,
      satisfiedBy: null,
    };
  }

  const mainWarehouseId = mainWarehouse.id;

  const directOpening = await prisma.stockMovement.findFirst({
    where: {
      movementType: "OPENING_STOCK",
      warehouseId: mainWarehouseId,
      sku: eligibleSkuWhere(storeId),
      OR: [
        { referenceType: null },
        { referenceType: { not: INVENTORY_IMPORT_REFERENCE_TYPE } },
      ],
    },
    select: { id: true },
  });

  if (directOpening) {
    return {
      storeId,
      ready: true,
      hasActiveMainWarehouse: true,
      hasEnabledActiveProduct: true,
      hasQualifyingOpeningStock: true,
      satisfiedBy: "direct_opening",
    };
  }

  // Cheap gate: only hit import batch/row tables when an import-stamped
  // opening exists on Main. Avoids requiring G23 tables for the common
  // direct-opening / not-yet-stocked paths.
  const importStampedOpening = await prisma.stockMovement.findFirst({
    where: {
      movementType: "OPENING_STOCK",
      warehouseId: mainWarehouseId,
      referenceType: INVENTORY_IMPORT_REFERENCE_TYPE,
      sku: eligibleSkuWhere(storeId),
    },
    select: { id: true },
  });

  if (!importStampedOpening) {
    return {
      storeId,
      ready: false,
      hasActiveMainWarehouse: true,
      hasEnabledActiveProduct: true,
      hasQualifyingOpeningStock: false,
      satisfiedBy: null,
    };
  }

  const importQualified = await findCompletedImportQualifyingOpening(
    storeId,
    mainWarehouseId,
  );

  if (importQualified) {
    return {
      storeId,
      ready: true,
      hasActiveMainWarehouse: true,
      hasEnabledActiveProduct: true,
      hasQualifyingOpeningStock: true,
      satisfiedBy: "completed_import",
    };
  }

  return {
    storeId,
    ready: false,
    hasActiveMainWarehouse: true,
    hasEnabledActiveProduct: true,
    hasQualifyingOpeningStock: false,
    satisfiedBy: null,
  };
}

/**
 * Verifies COMPLETED batch → POSTED opening row → StockMovement chain using
 * persisted FKs (row.movementId, movement.referenceId/batchId). No timestamp
 * or quantity inference.
 */
async function findCompletedImportQualifyingOpening(
  storeId: string,
  mainWarehouseId: string,
): Promise<boolean> {
  const postedOpeningRows = await prisma.inventoryImportRow.findMany({
    where: {
      storeId,
      mode: "opening",
      status: "POSTED",
      warehouseId: mainWarehouseId,
      movementId: { not: null },
      skuId: { not: null },
      batch: { storeId, status: "COMPLETED" },
    },
    select: {
      batchId: true,
      skuId: true,
      movementId: true,
      warehouseId: true,
    },
  });

  if (postedOpeningRows.length === 0) return false;

  const skuIds = [
    ...new Set(
      postedOpeningRows
        .map((r) => r.skuId)
        .filter((id): id is string => id != null),
    ),
  ];

  const eligibleSkus = await prisma.sku.findMany({
    where: {
      id: { in: skuIds },
      ...eligibleSkuWhere(storeId),
    },
    select: { id: true },
  });
  const eligibleSkuIds = new Set(eligibleSkus.map((s) => s.id));

  const candidates = postedOpeningRows.filter(
    (r) =>
      r.skuId != null &&
      r.movementId != null &&
      eligibleSkuIds.has(r.skuId),
  );
  if (candidates.length === 0) return false;

  // Confirm durable movement evidence matches row + batch linkage (one query).
  const movement = await prisma.stockMovement.findFirst({
    where: {
      OR: candidates.map((row) => ({
        id: row.movementId!,
        movementType: "OPENING_STOCK" as const,
        warehouseId: mainWarehouseId,
        skuId: row.skuId!,
        referenceType: INVENTORY_IMPORT_REFERENCE_TYPE,
        referenceId: row.batchId,
      })),
    },
    select: { id: true },
  });

  return movement != null;
}
