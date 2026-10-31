import { z } from "zod";
import { hasValidQtyScale, type QuantityMode } from "@/lib/quantity";

export const quantityModeSchema = z.enum(["discrete", "measured"]);

/** Positive quantity with at most 4 decimal places (inventory scale). */
export const positiveQtySchema = z
  .number({ invalid_type_error: "Quantity must be a number." })
  .finite("Quantity must be finite.")
  .positive("Quantity must be greater than zero.")
  .refine((n) => hasValidQtyScale(n), {
    message: "Quantity supports at most 4 decimal places.",
  });

/** Optional brand / unit label helpers for catalogue. */
export const optionalShortText = z
  .string()
  .trim()
  .max(120)
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null));

export type QuantityModeValue = QuantityMode;
