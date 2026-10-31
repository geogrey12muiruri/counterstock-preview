/**
 * Shared quantity rules for CounterStock retail (Phase 2).
 * Storage: Decimal(18,4). Sell unit === stock unit (no conversion).
 */

export const QTY_SCALE = 4;

export type QuantityMode = "discrete" | "measured";

/** Round to inventory scale (4dp). Use for all qty arithmetic results. */
export function roundQty(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

export function hasValidQtyScale(n: number): boolean {
  return Number.isFinite(n) && roundQty(n) === n;
}

export function isPositiveQuantity(n: number): boolean {
  return Number.isFinite(n) && n > 0 && hasValidQtyScale(n);
}

export function isValidForQuantityMode(n: number, mode: QuantityMode): boolean {
  if (!isPositiveQuantity(n)) return false;
  if (mode === "discrete") return Number.isInteger(n);
  return true;
}

/**
 * Non-negative magnitude for mode (allows 0 for setTo counted qty).
 * Sign is not represented here — callers pass Math.abs(delta) or counted qty.
 */
export function isValidNonNegativeForQuantityMode(
  n: number,
  mode: QuantityMode,
): boolean {
  if (!Number.isFinite(n) || n < 0 || !hasValidQtyScale(n)) return false;
  if (mode === "discrete") return Number.isInteger(n);
  return true;
}

export function quantityModeError(mode: QuantityMode): string {
  return mode === "discrete"
    ? "This product is sold in whole units only."
    : "Quantity must be greater than zero with at most 4 decimal places.";
}

/** Line total from qty × unit price; money at 4dp. */
export function lineAmount(quantity: number, unitPrice: number): number {
  return Math.round(quantity * unitPrice * 10_000) / 10_000;
}
