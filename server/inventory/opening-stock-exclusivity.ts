import type { Prisma } from "@prisma/client";
import { Prisma as PrismaClient } from "@prisma/client";
import { fail } from "@/server/inventory/inventory-errors";

/**
 * G1 — one OPENING_STOCK movement per (warehouseId, skuId).
 * Database: partial unique index (SQL-owned; see migration).
 * Application: assert after InventoryBalance FOR UPDATE (see applyStockChange).
 */
export const OPENING_STOCK_UNIQUE_INDEX =
  "StockMovement_opening_stock_warehouse_sku_key";

/** Fields that Prisma reports in P2002.target for the G1 partial unique index. */
const G1_UNIQUE_TARGET_FIELDS = new Set(["warehouseId", "skuId"]);

type Tx = Prisma.TransactionClient;

/** Reject if an opening movement already exists for this warehouse × SKU. */
export async function assertOpeningStockNotYetSet(
  tx: Tx,
  warehouseId: string,
  skuId: string,
): Promise<void> {
  const prior = await tx.stockMovement.findFirst({
    where: {
      warehouseId,
      skuId,
      movementType: "OPENING_STOCK",
    },
    select: { id: true },
  });
  if (prior) {
    fail(
      "OPENING_ALREADY_SET",
      "Opening stock already set for this warehouse and SKU.",
    );
  }
}

function targetMentionsOpeningIndex(target: unknown): boolean {
  if (typeof target === "string") {
    return target.includes(OPENING_STOCK_UNIQUE_INDEX);
  }
  if (Array.isArray(target)) {
    return target.some(
      (t) => typeof t === "string" && t.includes(OPENING_STOCK_UNIQUE_INDEX),
    );
  }
  return false;
}

/**
 * True when Prisma reports the G1 unique as the field set {warehouseId, skuId}
 * on StockMovement (observed during local rehearsal — index name not present).
 * Order-independent; rejects partial or expanded field lists.
 */
function isG1StockMovementFieldTarget(meta: Record<string, unknown>): boolean {
  if (meta.modelName !== "StockMovement") return false;
  const target = meta.target;
  if (!Array.isArray(target) || target.length !== G1_UNIQUE_TARGET_FIELDS.size) {
    return false;
  }
  const fields = new Set<string>();
  for (const item of target) {
    if (typeof item !== "string") return false;
    fields.add(item);
  }
  if (fields.size !== G1_UNIQUE_TARGET_FIELDS.size) return false;
  for (const required of G1_UNIQUE_TARGET_FIELDS) {
    if (!fields.has(required)) return false;
  }
  return true;
}

/**
 * True only for unique violations of the G1 opening partial unique index.
 * Accepts index-name evidence when present, or the verified Prisma metadata
 * shape (StockMovement + exactly warehouseId & skuId). Does not treat unrelated
 * P2002 errors as opening conflicts.
 */
export function isOpeningStockUniqueViolation(e: unknown): boolean {
  if (
    !(e instanceof PrismaClient.PrismaClientKnownRequestError) ||
    e.code !== "P2002"
  ) {
    return false;
  }
  const meta =
    e.meta && typeof e.meta === "object"
      ? (e.meta as Record<string, unknown>)
      : {};

  const constraint = meta.constraint;
  if (
    typeof constraint === "string" &&
    constraint.includes(OPENING_STOCK_UNIQUE_INDEX)
  ) {
    return true;
  }
  if (targetMentionsOpeningIndex(meta.target)) {
    return true;
  }
  // Prisma sometimes surfaces only the index name in the message.
  if (
    typeof e.message === "string" &&
    e.message.includes(OPENING_STOCK_UNIQUE_INDEX)
  ) {
    return true;
  }
  // Local rehearsal (Prisma 6.x): meta is fields-only, no index name.
  if (isG1StockMovementFieldTarget(meta)) {
    return true;
  }
  return false;
}
