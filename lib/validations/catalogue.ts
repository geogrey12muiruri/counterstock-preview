import { z } from "zod";
import {
  generateSkuCodeFromName,
  isValidSkuCode,
  normalizeSkuCode,
} from "@/server/catalogue/sku-normalize";
import { quantityModeSchema } from "@/lib/validations/quantity";
import {
  isWritableTrackingPolicy,
  TRACKING_POLICY_UNSUPPORTED_MESSAGE,
} from "@/lib/catalogue/tracking-policy";

export const productTypeSchema = z.enum(["stocked", "non_stocked"]);
/** Full enum (schema / reads). Writes must pass the G5 writable refine. */
export const trackingPolicySchema = z.enum(["none", "lot", "serial"]);

/**
 * Create: omit empty → undefined.
 * Accept null as well — clients often send `field || null` for blank optionals.
 */
const optionalBrandCreate = z
  .string()
  .trim()
  .max(120)
  .nullable()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined));

const optionalUnitLabelCreate = z
  .string()
  .trim()
  .max(32)
  .nullable()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined));

/** Update: undefined = leave; null/"" = clear. */
const optionalBrandUpdate = z
  .string()
  .trim()
  .max(120)
  .nullable()
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    return v && v.length > 0 ? v : null;
  });

const optionalUnitLabelUpdate = z
  .string()
  .trim()
  .max(32)
  .nullable()
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    return v && v.length > 0 ? v : null;
  });
export const productStatusSchema = z.enum([
  "draft",
  "active",
  "inactive",
  "discontinued",
  "archived",
]);
export const categoryStatusSchema = z.enum(["active", "archived"]);

const skuCodeInput = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .transform(normalizeSkuCode)
  .refine(isValidSkuCode, {
    message: "SKU must be 1–64 chars: A–Z, 0–9, ., _, -",
  });

export const createProductBodySchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    description: z
      .string()
      .trim()
      .max(2000)
      .optional()
      .transform((v) => (v && v.length > 0 ? v : undefined)),
    brand: optionalBrandCreate,
    unitLabel: optionalUnitLabelCreate,
    quantityMode: quantityModeSchema.default("discrete"),
    type: productTypeSchema.default("stocked"),
    categoryId: z.string().min(1).nullable().optional(),
    trackingPolicy: trackingPolicySchema.default("none"),
    isStockable: z.boolean().optional(),
    isSellable: z.boolean().default(true),
    isPurchasable: z.boolean().default(true),
    skuCode: z
      .string()
      .trim()
      .max(64)
      .optional()
      .transform((v) => (v && v.length > 0 ? normalizeSkuCode(v) : undefined))
      .refine((v) => v === undefined || isValidSkuCode(v), {
        message: "Invalid SKU code",
      }),
    /** Workspace store — authoritative organization source. */
    storeId: z.string().min(1),
    /** Enable the new product in `storeId` (default true). */
    enableForStore: z.boolean().default(true),
    /**
     * Activate after create (default true). Only active products may take
     * new stock in / sales — leaving draft is an explicit opt-out.
     */
    activate: z.boolean().default(true),
  })
  .refine(
    (data) =>
      data.isStockable === undefined ||
      data.isStockable === (data.type === "stocked"),
    {
      message: "isStockable is derived from type and cannot contradict it.",
      path: ["isStockable"],
    },
  )
  .superRefine((data, ctx) => {
    // G5: reject lot/serial on create (do not silently coerce).
    if (!isWritableTrackingPolicy(data.trackingPolicy)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["trackingPolicy"],
        message: TRACKING_POLICY_UNSUPPORTED_MESSAGE,
      });
    }
  })
  .transform((data) => {
    const isStockable = data.type === "stocked";
    const trackingPolicy = isStockable ? data.trackingPolicy : ("none" as const);
    return { ...data, isStockable, trackingPolicy };
  });

const storeIdField = z.string().min(1);

export const updateProductBodySchema = z
  .object({
    storeId: storeIdField,
    name: z.string().trim().min(1).max(200).optional(),
    description: z
      .string()
      .trim()
      .max(2000)
      .nullable()
      .optional()
      .transform((v) => (v === "" ? null : v)),
    brand: optionalBrandUpdate,
    unitLabel: optionalUnitLabelUpdate,
    quantityMode: quantityModeSchema.optional(),
    type: productTypeSchema.optional(),
    categoryId: z.string().min(1).nullable().optional(),
    trackingPolicy: trackingPolicySchema.optional(),
    isStockable: z.boolean().optional(),
    isSellable: z.boolean().optional(),
    isPurchasable: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.description !== undefined ||
      v.brand !== undefined ||
      v.unitLabel !== undefined ||
      v.quantityMode !== undefined ||
      v.type !== undefined ||
      v.categoryId !== undefined ||
      v.trackingPolicy !== undefined ||
      v.isStockable !== undefined ||
      v.isSellable !== undefined ||
      v.isPurchasable !== undefined,
    { message: "At least one field required" },
  )
  .superRefine((data, ctx) => {
    // G5: reject new lot/serial writes; omitting the field leaves legacy values intact.
    if (
      data.trackingPolicy !== undefined &&
      !isWritableTrackingPolicy(data.trackingPolicy)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["trackingPolicy"],
        message: TRACKING_POLICY_UNSUPPORTED_MESSAGE,
      });
    }
  });

export const changeSkuCodeBodySchema = z.object({
  storeId: storeIdField,
  code: skuCodeInput,
});

export const productLifecycleBodySchema = z
  .object({
    storeId: storeIdField,
    action: z.enum(["activate", "deactivate", "discontinue", "archive", "restore"]),
    categoryId: z.string().min(1).nullable().optional(),
  })
  .refine((v) => v.categoryId === undefined || v.action === "restore", {
    message: "categoryId is only accepted for restore.",
    path: ["categoryId"],
  });

export const createCategoryBodySchema = z.object({
  storeId: storeIdField,
  name: z.string().trim().min(1).max(120),
  parentId: z.string().min(1).nullable().optional(),
  sortOrder: z.number().int().min(0).max(99999).optional(),
});

export const updateCategoryBodySchema = z
  .object({
    storeId: storeIdField,
    name: z.string().trim().min(1).max(120).optional(),
    sortOrder: z.number().int().min(0).max(99999).optional(),
  })
  .refine((v) => v.name !== undefined || v.sortOrder !== undefined, {
    message: "At least one field required",
  });

export const moveCategoryBodySchema = z.object({
  storeId: storeIdField,
  parentId: z.string().min(1).nullable(),
});

export const updateStoreConfigBodySchema = z
  .object({
    storeId: storeIdField,
    enabled: z.boolean().optional(),
    salesEnabled: z.boolean().optional(),
    purchasingEnabled: z.boolean().optional(),
    reorderPoint: z
      .number()
      .min(0)
      .nullable()
      .optional(),
    reorderQuantity: z
      .number()
      .min(0)
      .nullable()
      .optional(),
  })
  .refine(
    (v) =>
      v.enabled !== undefined ||
      v.salesEnabled !== undefined ||
      v.purchasingEnabled !== undefined ||
      v.reorderPoint !== undefined ||
      v.reorderQuantity !== undefined,
    { message: "At least one field required" },
  );

export const enableProductForStoreBodySchema = z.object({
  storeId: z.string().min(1),
  enabled: z.boolean().default(true),
  salesEnabled: z.boolean().default(true),
  purchasingEnabled: z.boolean().default(true),
});

/** Parsed body (Zod defaults applied). Callers must pass schema.parse/safeParse `.data`. */
export type CreateProductBody = z.output<typeof createProductBodySchema>;
export type UpdateProductBody = z.output<typeof updateProductBodySchema>;

export { generateSkuCodeFromName, normalizeSkuCode, isValidSkuCode };
