import { z } from "zod";

import { positiveQtySchema } from "@/lib/validations/quantity";

const positiveIntQty = positiveQtySchema;

const nonNegativeMoney = z
  .number({ invalid_type_error: "Unit cost must be a number." })
  .finite("Unit cost must be finite.")
  .nonnegative("Unit cost cannot be negative.")
  .refine((n) => Math.round(n * 10000) / 10000 === n, {
    message: "Unit cost supports at most 4 decimal places.",
  });

const optionalNotes = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined));

const poLineSchema = z.object({
  skuId: z.string().min(1),
  quantityOrdered: positiveIntQty,
  unitCost: nonNegativeMoney,
});

export const createPurchaseOrderBodySchema = z.object({
  supplierId: z.string().min(1),
  warehouseId: z.string().min(1),
  notes: optionalNotes,
  lines: z
    .array(poLineSchema)
    .min(1, "Add at least one purchase order line.")
    .max(200),
});

export const updateDraftPurchaseOrderBodySchema = z.object({
  supplierId: z.string().min(1).optional(),
  notes: optionalNotes,
  lines: z
    .array(poLineSchema)
    .min(1, "Add at least one purchase order line.")
    .max(200)
    .optional(),
});

export const receivePurchaseOrderBodySchema = z.object({
  notes: optionalNotes,
  lines: z
    .array(
      z.object({
        purchaseOrderLineId: z.string().min(1),
        quantityReceived: positiveIntQty,
      }),
    )
    .min(1, "Add at least one receipt line.")
    .max(200),
});

export const cancelPurchaseOrderBodySchema = z.object({
  reason: optionalNotes,
});

export const purchaseOrderListQuerySchema = z.object({
  status: z
    .enum([
      "DRAFT",
      "ORDERED",
      "PARTIALLY_RECEIVED",
      "RECEIVED",
      "CANCELLED",
    ])
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type CreatePurchaseOrderBody = z.infer<
  typeof createPurchaseOrderBodySchema
>;
export type UpdateDraftPurchaseOrderBody = z.infer<
  typeof updateDraftPurchaseOrderBodySchema
>;
export type ReceivePurchaseOrderBody = z.infer<
  typeof receivePurchaseOrderBodySchema
>;
export type CancelPurchaseOrderBody = z.infer<
  typeof cancelPurchaseOrderBodySchema
>;
export type PurchaseOrderListQuery = z.infer<
  typeof purchaseOrderListQuerySchema
>;

export function purchaseOrderStatusLabel(status: string) {
  switch (status) {
    case "DRAFT":
      return "Draft";
    case "ORDERED":
      return "Ordered";
    case "PARTIALLY_RECEIVED":
      return "Partially received";
    case "RECEIVED":
      return "Received";
    case "CANCELLED":
      return "Cancelled";
    default:
      return status;
  }
}
