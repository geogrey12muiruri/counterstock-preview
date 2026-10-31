import { z } from "zod";
import { positiveQtySchema } from "@/lib/validations/quantity";

const nonNegativeMoney = z
  .number({ invalid_type_error: "Amount must be a number." })
  .finite("Amount must be finite.")
  .nonnegative("Amount cannot be negative.")
  .refine((n) => Math.round(n * 10000) / 10000 === n, {
    message: "Amount supports at most 4 decimal places.",
  });

/** Line identity only — unit prices are resolved server-side from StoreSkuSellPrice (BD-2).
 *  Quantity scale/mode is enforced against Product.quantityMode in checkout. */
const posLineSchema = z.object({
  skuId: z.string().min(1),
  quantity: positiveQtySchema,
});

export const paymentMethodSchema = z.enum(["CASH", "MOBILE_MONEY", "CARD"]);

export const posCheckoutBodySchema = z.object({
  warehouseId: z.string().min(1).optional(),
  customerId: z
    .string()
    .min(1)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  notes: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  lines: z.array(posLineSchema).min(1, "Add at least one line.").max(200),
  paymentMethod: paymentMethodSchema,
  amountTendered: nonNegativeMoney.optional(),
  paymentReference: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  discountAmount: nonNegativeMoney.optional().default(0),
  /** Client-generated UUID/ULID retained for the Complete attempt (retries reuse the same key). */
  idempotencyKey: z
    .string()
    .trim()
    .min(8, "Idempotency key is required.")
    .max(128, "Idempotency key is too long."),
});

export const posProductSearchQuerySchema = z.object({
  q: z.string().trim().max(120).default(""),
  warehouseId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const posSalesListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});

export type PosCheckoutBody = z.infer<typeof posCheckoutBodySchema>;
export type PosProductSearchQuery = z.infer<typeof posProductSearchQuerySchema>;
export type PosSalesListQuery = z.infer<typeof posSalesListQuerySchema>;
export type PaymentMethodValue = z.infer<typeof paymentMethodSchema>;

export type PosCheckoutValidationCode =
  | "INVALID_QUANTITY"
  | "PAYMENT_INVALID"
  | "INVALID_IDEMPOTENCY_KEY"
  | "VALIDATION_ERROR";

/**
 * Map Zod checkout failures to stable API codes (not always INVALID_QUANTITY).
 * Returns only the first issue message — no issue paths or stack traces.
 */
export function mapPosCheckoutValidationError(
  error: z.ZodError,
): { code: PosCheckoutValidationCode; error: string } {
  const issue = error.issues[0];
  const message = issue?.message ?? "Invalid checkout.";
  const path = (issue?.path ?? []).map(String);

  if (path.includes("quantity")) {
    return { code: "INVALID_QUANTITY", error: message };
  }
  if (path.includes("paymentMethod")) {
    return { code: "PAYMENT_INVALID", error: message };
  }
  if (path.includes("idempotencyKey")) {
    return { code: "INVALID_IDEMPOTENCY_KEY", error: message };
  }
  return { code: "VALIDATION_ERROR", error: message };
}

export function paymentMethodLabel(method: string): string {
  switch (method) {
    case "CASH":
      return "Cash";
    case "MOBILE_MONEY":
      return "Mobile money";
    case "CARD":
      return "Card";
    default:
      return method;
  }
}
