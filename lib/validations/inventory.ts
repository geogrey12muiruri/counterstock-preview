import { z } from "zod";
import { hasValidQtyScale } from "@/lib/quantity";
import { positiveQtySchema } from "@/lib/validations/quantity";

export const STOCK_ADJUSTMENT_REASONS = [
  "COUNT",
  "DAMAGE",
  "LOSS",
  "FOUND",
  "DATA_FIX",
  "OTHER",
] as const;

export type StockAdjustmentReasonValue =
  (typeof STOCK_ADJUSTMENT_REASONS)[number];

/** Phase 2: up to 4dp; discrete vs measured enforced server-side per product. */
const positiveQty = positiveQtySchema;

const nonNegativeQty = z
  .number({ invalid_type_error: "Quantity must be a number." })
  .finite("Quantity must be finite.")
  .nonnegative("Quantity cannot be negative.")
  .refine((n) => hasValidQtyScale(n), {
    message: "Quantity supports at most 4 decimal places.",
  });

const signedNonZeroQty = z
  .number({ invalid_type_error: "Quantity must be a number." })
  .finite("Quantity must be finite.")
  .refine((n) => n !== 0, { message: "Adjustment delta cannot be zero." })
  .refine((n) => hasValidQtyScale(n), {
    message: "Quantity supports at most 4 decimal places.",
  });

const optionalNotes = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined));

export const openingStockBodySchema = z.object({
  warehouseId: z.string().min(1),
  skuId: z.string().min(1),
  quantity: positiveQty,
  notes: optionalNotes,
  referenceType: z
    .string()
    .trim()
    .max(64)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  referenceId: z
    .string()
    .trim()
    .max(128)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});

export const receiveStockBodySchema = z.object({
  warehouseId: z.string().min(1),
  skuId: z.string().min(1),
  quantity: positiveQty,
  notes: optionalNotes,
  referenceType: z
    .string()
    .trim()
    .max(64)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  referenceId: z
    .string()
    .trim()
    .max(128)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});

export const adjustStockBodySchema = z
  .object({
    warehouseId: z.string().min(1),
    skuId: z.string().min(1),
    mode: z.enum(["delta", "setTo"]),
    quantityDelta: signedNonZeroQty.optional(),
    countedQuantity: nonNegativeQty.optional(),
    reasonCode: z.enum(STOCK_ADJUSTMENT_REASONS),
    notes: optionalNotes,
  })
  .superRefine((v, ctx) => {
    if (v.mode === "delta") {
      if (v.quantityDelta === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "quantityDelta is required for delta mode.",
          path: ["quantityDelta"],
        });
      }
    } else if (v.countedQuantity === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "countedQuantity is required for setTo mode.",
        path: ["countedQuantity"],
      });
    }
  });

export const inventoryListQuerySchema = z.object({
  warehouseId: z.string().min(1).optional(),
  q: z.string().trim().max(200).optional(),
  includeZero: z
    .enum(["0", "1", "true", "false"])
    .optional()
    .transform((v) => v === "1" || v === "true"),
  lowStock: z
    .enum(["0", "1", "true", "false"])
    .optional()
    .transform((v) => v === "1" || v === "true"),
  /** Products vs Locations — defaults to products. */
  view: z.enum(["products", "locations"]).optional().default("products"),
  /**
   * Product-view filters only (not location health).
   * - all: every aggregated SKU
   * - outOfStock: aggregate available = 0
   * - hasZeroLocations: at least one warehouse has zero on-hand
   */
  productFilter: z
    .enum(["all", "outOfStock", "hasZeroLocations"])
    .optional()
    .default("all"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
});

export type OpeningStockBody = z.infer<typeof openingStockBodySchema>;
export type ReceiveStockBody = z.infer<typeof receiveStockBodySchema>;
export type AdjustStockBody = z.infer<typeof adjustStockBodySchema>;
export type InventoryListQuery = z.infer<typeof inventoryListQuerySchema>;

const transferLineSchema = z.object({
  skuId: z.string().min(1),
  quantity: positiveQty,
});

export const createTransferBodySchema = z.object({
  fromWarehouseId: z.string().min(1),
  toWarehouseId: z.string().min(1),
  notes: optionalNotes,
  lines: z
    .array(transferLineSchema)
    .min(1, "Add at least one transfer line.")
    .max(200),
});

export const updateDraftTransferBodySchema = z.object({
  notes: optionalNotes,
  lines: z
    .array(transferLineSchema)
    .min(1, "Add at least one transfer line.")
    .max(200)
    .optional(),
});

export const cancelTransferBodySchema = z.object({
  reason: optionalNotes,
});

export const transferListQuerySchema = z.object({
  status: z
    .enum(["DRAFT", "IN_TRANSIT", "COMPLETED", "CANCELLED"])
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type CreateTransferBody = z.infer<typeof createTransferBodySchema>;
export type UpdateDraftTransferBody = z.infer<
  typeof updateDraftTransferBodySchema
>;
export type CancelTransferBody = z.infer<typeof cancelTransferBodySchema>;
export type TransferListQuery = z.infer<typeof transferListQuerySchema>;

export function adjustmentReasonLabel(code: string): string {
  switch (code) {
    case "COUNT":
      return "Count";
    case "DAMAGE":
      return "Damage";
    case "LOSS":
      return "Loss";
    case "FOUND":
      return "Found";
    case "DATA_FIX":
      return "Data fix";
    default:
      return "Other";
  }
}
