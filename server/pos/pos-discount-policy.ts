/**
 * POS discount policy boundary (Phase 1).
 *
 * BD-1 (unrestricted 100% discounts / zero-total authority) remains unresolved.
 * This helper is the single place to tighten caps or require elevated permission later.
 * Until BD-1 lands, any actor with `pos.checkout` may discount up to the full subtotal
 * (including zero-total sales) — financial integrity only, not a business approval.
 */

import { fail } from "@/server/inventory/inventory-errors";

export function assertPosDiscountAllowed(
  discountAmount: number,
  subtotal: number,
): void {
  if (!Number.isFinite(discountAmount) || discountAmount < 0) {
    fail("PAYMENT_INVALID", "Discount cannot be negative.");
  }
  if (discountAmount > subtotal) {
    fail("PAYMENT_INVALID", "Discount cannot exceed the sale subtotal.");
  }
  // BD-1: no additional percentage cap or manager gate in Phase 1.
}
