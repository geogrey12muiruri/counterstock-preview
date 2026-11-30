import { Prisma, type StockMovementType } from "@prisma/client";
import { Prisma as PrismaNamespace } from "@prisma/client";
import { fail } from "@/server/inventory/inventory-errors";
import { assertOpeningStockNotYetSet } from "@/server/inventory/opening-stock-exclusivity";
import { lockInventoryBalance } from "@/server/inventory/reserve-stock";
import type { StockAdjustmentReasonValue } from "@/lib/validations/inventory";

type Tx = Prisma.TransactionClient;

export type ApplyStockChangeInput = {
  warehouseId: string;
  skuId: string;
  movementType: StockMovementType;
  /** Signed integer delta. Mutually exclusive with setToQuantity. */
  quantityDelta?: number;
  /** Absolute target on-hand. Mutually exclusive with quantityDelta. */
  setToQuantity?: number;
  reasonCode?: StockAdjustmentReasonValue | null;
  notes?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  createdById: string;
  /**
   * Called after lock + delta resolution, before movement insert.
   * Use for lifecycle gates that depend on delta sign (setTo).
   */
  assertDelta?: (quantityDelta: number, quantityBefore: number) => void;
};

export type ApplyStockChangeResult = {
  balanceId: string;
  quantityBefore: number;
  quantityAfter: number;
  quantityDelta: number;
  movementId: string;
};

/**
 * Centralized lock → read → validate → movement → balance update for on-hand
 * changes. Rejects any final on-hand below 0 or below the reserved quantity.
 * Fulfilment of reserved stock uses consumeReservedStock instead.
 */
export async function applyStockChange(
  tx: Tx,
  input: ApplyStockChangeInput,
): Promise<ApplyStockChangeResult> {
  const hasDelta = input.quantityDelta !== undefined;
  const hasSetTo = input.setToQuantity !== undefined;
  if (hasDelta === hasSetTo) {
    fail(
      "INVALID_QUANTITY",
      "Provide exactly one of quantityDelta or setToQuantity.",
    );
  }

  const qtyOk = (n: number) => {
    const r = Math.round(n * 10_000) / 10_000;
    return Number.isFinite(n) && r === n;
  };

  if (hasDelta) {
    if (!qtyOk(input.quantityDelta!) || input.quantityDelta === 0) {
      fail(
        "INVALID_QUANTITY",
        "Stock change delta must be a non-zero quantity with at most 4 decimal places.",
      );
    }
  } else if (!qtyOk(input.setToQuantity!) || input.setToQuantity! < 0) {
    fail(
      "INVALID_QUANTITY",
      "Target quantity must be a non-negative quantity with at most 4 decimal places.",
    );
  }

  // Serialize writers for this warehouse×SKU. ensureRow inserts a 0/0 balance
  // when absent so FOR UPDATE always has a real row (absent-row phantom avoided).
  const row = await lockInventoryBalance(tx, input.warehouseId, input.skuId);

  // G1: exclusivity check must run under the balance lock, not before it.
  if (input.movementType === "OPENING_STOCK") {
    await assertOpeningStockNotYetSet(tx, input.warehouseId, input.skuId);
  }

  const before = row.quantityOnHand;
  const reserved = row.quantityReserved;
  const quantityDelta = hasSetTo
    ? input.setToQuantity! - before
    : input.quantityDelta!;

  if (quantityDelta === 0) {
    fail("NOOP_ADJUSTMENT", "Counted quantity matches on-hand; no change.");
  }

  input.assertDelta?.(quantityDelta, before);

  const after = before + quantityDelta;
  if (after < 0) {
    fail(
      "INSUFFICIENT_STOCK",
      `Insufficient stock: on hand ${before}, delta ${quantityDelta}.`,
    );
  }
  // Validated on the final balance, so setTo below reserved is rejected too.
  if (after < reserved) {
    fail(
      "INSUFFICIENT_AVAILABLE",
      `Cannot reduce on hand to ${after}: ${reserved} reserved. Cancel or fulfil orders first.`,
    );
  }

  const deltaDec = new PrismaNamespace.Decimal(quantityDelta);
  const beforeDec = new PrismaNamespace.Decimal(before);
  const afterDec = new PrismaNamespace.Decimal(after);

  const movement = await tx.stockMovement.create({
    data: {
      organizationId: row.organizationId,
      warehouseId: input.warehouseId,
      skuId: input.skuId,
      movementType: input.movementType,
      quantityDelta: deltaDec,
      quantityBefore: beforeDec,
      quantityAfter: afterDec,
      reasonCode: input.reasonCode ?? null,
      notes: input.notes ?? null,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      createdById: input.createdById,
    },
    select: { id: true },
  });

  await tx.inventoryBalance.update({
    where: { id: row.id },
    data: { quantityOnHand: afterDec },
  });

  return {
    balanceId: row.id,
    quantityBefore: before,
    quantityAfter: after,
    quantityDelta,
    movementId: movement.id,
  };
}
