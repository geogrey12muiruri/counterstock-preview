import { z } from "zod";

/** A configured store price must be > 0 (DB CHECK on StoreSkuSellPrice), ≤4 decimal places. */
export const positiveMoney = z
  .number({ invalid_type_error: "Unit price must be a number." })
  .finite("Unit price must be finite.")
  .positive("Unit price must be greater than zero.")
  .refine((n) => Math.round(n * 10000) / 10000 === n, {
    message: "Unit price supports at most 4 decimal places.",
  });

export const pricingLookupQuerySchema = z.object({
  storeId: z.string().min(1, "storeId is required."),
  skuId: z.string().min(1, "skuId is required."),
});

export const setStoreSkuPriceBodySchema = z.object({
  storeId: z.string().min(1, "storeId is required."),
  skuId: z.string().min(1, "skuId is required."),
  unitPrice: positiveMoney,
});

export const clearStoreSkuPriceBodySchema = z.object({
  storeId: z.string().min(1, "storeId is required."),
  skuId: z.string().min(1, "skuId is required."),
});

export type PricingLookupQuery = z.infer<typeof pricingLookupQuerySchema>;
export type SetStoreSkuPriceBody = z.infer<typeof setStoreSkuPriceBodySchema>;
export type ClearStoreSkuPriceBody = z.infer<
  typeof clearStoreSkuPriceBodySchema
>;
