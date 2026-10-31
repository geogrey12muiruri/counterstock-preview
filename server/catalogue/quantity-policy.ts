import type { Prisma, QuantityMode } from "@prisma/client";
import {
  isValidForQuantityMode,
  isValidNonNegativeForQuantityMode,
  quantityModeError,
  type QuantityMode as QtyMode,
} from "@/lib/quantity";
import { fail } from "@/server/inventory/inventory-errors";

export function assertQuantityForProductMode(
  quantity: number,
  mode: QuantityMode | QtyMode,
  label = "Quantity",
): void {
  if (!isValidForQuantityMode(quantity, mode as QtyMode)) {
    fail("INVALID_QUANTITY", `${label}: ${quantityModeError(mode as QtyMode)}`);
  }
}

/**
 * For counted / absolute quantities that may be zero (adjustment setTo).
 * Discrete: whole numbers only. Measured: ≤4dp. Sign must already be stripped.
 */
export function assertNonNegativeQuantityForProductMode(
  quantity: number,
  mode: QuantityMode | QtyMode,
  label = "Quantity",
): void {
  if (!isValidNonNegativeForQuantityMode(quantity, mode as QtyMode)) {
    fail(
      "INVALID_QUANTITY",
      mode === "discrete"
        ? `${label}: ${quantityModeError(mode as QtyMode)}`
        : `${label}: Quantity must be non-negative with at most 4 decimal places.`,
    );
  }
}

/** Enforce quantityMode on positive line quantities (PO / transfer drafts). */
export function assertLineQuantitiesForProductModes(
  lines: Array<{ skuId: string; quantity: number }>,
  products: Map<string, { quantityMode: QuantityMode | QtyMode }>,
  label: string,
): void {
  for (const line of lines) {
    const product = products.get(line.skuId);
    if (!product) {
      fail("SKU_NOT_FOUND", "SKU not found.");
    }
    assertQuantityForProductMode(line.quantity, product.quantityMode, label);
  }
}

function isNonIntegerQuantity(value: { toNumber?: () => number } | number): boolean {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && !Number.isInteger(n);
}

/**
 * True when any warehouse balance for the SKUs has a non-integer on-hand or
 * reserved quantity. Aggregates are insufficient (1.5 + 1.5 would look whole).
 * Used to block measured → discrete without mutating balances.
 */
export async function skuHasFractionalBalances(
  tx: Prisma.TransactionClient,
  organizationId: string,
  skuIds: string[],
): Promise<boolean> {
  if (skuIds.length === 0) return false;
  const balances = await tx.inventoryBalance.findMany({
    where: {
      skuId: { in: skuIds },
      warehouse: { store: { organizationId } },
    },
    select: { quantityOnHand: true, quantityReserved: true },
  });
  return balances.some(
    (b) =>
      isNonIntegerQuantity(b.quantityOnHand) ||
      isNonIntegerQuantity(b.quantityReserved),
  );
}

/**
 * True when any open transfer / sales / purchase line for the SKUs carries a
 * non-integer quantity that would become illegal under discrete mode.
 */
export async function skuHasFractionalOpenLineQuantities(
  tx: Prisma.TransactionClient,
  organizationId: string,
  skuIds: string[],
): Promise<boolean> {
  if (skuIds.length === 0) return false;

  const [transferLines, salesLines, purchaseLines] = await Promise.all([
    tx.stockTransferLine.findMany({
      where: {
        skuId: { in: skuIds },
        transfer: {
          status: { in: ["DRAFT", "IN_TRANSIT"] },
          fromWarehouse: { store: { organizationId } },
        },
      },
      select: { quantityRequested: true, quantityShipped: true },
    }),
    tx.salesOrderLine.findMany({
      where: {
        skuId: { in: skuIds },
        order: {
          status: { in: ["DRAFT", "CONFIRMED"] },
          store: { organizationId },
        },
      },
      select: { quantity: true },
    }),
    tx.purchaseOrderLine.findMany({
      where: {
        skuId: { in: skuIds },
        purchaseOrder: {
          status: { in: ["DRAFT", "ORDERED", "PARTIALLY_RECEIVED"] },
          store: { organizationId },
        },
      },
      select: { quantityOrdered: true },
    }),
  ]);

  if (
    transferLines.some(
      (l) =>
        isNonIntegerQuantity(l.quantityRequested) ||
        (l.quantityShipped != null && isNonIntegerQuantity(l.quantityShipped)),
    )
  ) {
    return true;
  }
  if (salesLines.some((l) => isNonIntegerQuantity(l.quantity))) return true;
  if (purchaseLines.some((l) => isNonIntegerQuantity(l.quantityOrdered))) {
    return true;
  }
  return false;
}
