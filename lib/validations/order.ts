import { z } from "zod";

import { positiveQtySchema } from "@/lib/validations/quantity";

const positiveIntQty = positiveQtySchema;

const nonNegativeMoney = z
  .number({ invalid_type_error: "Unit price must be a number." })
  .finite("Unit price must be finite.")
  .nonnegative("Unit price cannot be negative.")
  .refine((n) => Math.round(n * 10000) / 10000 === n, {
    message: "Unit price supports at most 4 decimal places.",
  });

const optionalNotes = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined));

const orderLineSchema = z.object({
  skuId: z.string().min(1),
  quantity: positiveIntQty,
  unitPrice: nonNegativeMoney,
});

export const createOrderBodySchema = z.object({
  warehouseId: z.string().min(1),
  customerId: z
    .string()
    .min(1)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  notes: optionalNotes,
  lines: z
    .array(orderLineSchema)
    .min(1, "Add at least one order line.")
    .max(200),
});

export const updateDraftOrderBodySchema = z.object({
  customerId: z
    .string()
    .min(1)
    .nullable()
    .optional()
    .transform((v) => (v === "" ? null : v)),
  notes: optionalNotes,
  lines: z
    .array(orderLineSchema)
    .min(1, "Add at least one order line.")
    .max(200)
    .optional(),
});

export const cancelOrderBodySchema = z.object({
  reason: optionalNotes,
});

export const orderListQuerySchema = z.object({
  status: z
    .enum(["DRAFT", "CONFIRMED", "FULFILLED", "CANCELLED"])
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type CreateOrderBody = z.infer<typeof createOrderBodySchema>;
export type UpdateDraftOrderBody = z.infer<typeof updateDraftOrderBodySchema>;
export type CancelOrderBody = z.infer<typeof cancelOrderBodySchema>;
export type OrderListQuery = z.infer<typeof orderListQuerySchema>;

export function salesOrderStatusLabel(status: string) {
  switch (status) {
    case "DRAFT":
      return "Draft";
    case "CONFIRMED":
      return "Confirmed";
    case "FULFILLED":
      return "Fulfilled";
    case "CANCELLED":
      return "Cancelled";
    default:
      return status;
  }
}
