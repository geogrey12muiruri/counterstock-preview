import { createHash } from "node:crypto";
import type { PosCheckoutBody } from "@/lib/validations/pos";

/** Canonical payload fields that define an equivalent POS checkout attempt. */
export function canonicalPosCheckoutPayload(input: PosCheckoutBody): unknown {
  const lines = [...input.lines]
    .map((l) => ({ skuId: l.skuId, quantity: l.quantity }))
    .sort((a, b) => a.skuId.localeCompare(b.skuId));

  return {
    warehouseId: input.warehouseId ?? null,
    customerId: input.customerId ?? null,
    notes: input.notes ?? null,
    lines,
    paymentMethod: input.paymentMethod,
    amountTendered:
      input.amountTendered === undefined ? null : input.amountTendered,
    paymentReference: input.paymentReference ?? null,
    discountAmount: input.discountAmount ?? 0,
  };
}

export function hashPosCheckoutPayload(input: PosCheckoutBody): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalPosCheckoutPayload(input)))
    .digest("hex");
}
