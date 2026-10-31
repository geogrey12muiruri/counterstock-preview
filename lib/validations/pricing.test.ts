import { describe, expect, it } from "vitest";
import {
  clearStoreSkuPriceBodySchema,
  pricingLookupQuerySchema,
  setStoreSkuPriceBodySchema,
} from "@/lib/validations/pricing";

describe("pricing validation", () => {
  it("accepts positive prices with ≤4 decimals", () => {
    expect(
      setStoreSkuPriceBodySchema.safeParse({
        storeId: "st1",
        skuId: "sku1",
        unitPrice: 0.0001,
      }).success,
    ).toBe(true);
    expect(
      setStoreSkuPriceBodySchema.safeParse({
        storeId: "st1",
        skuId: "sku1",
        unitPrice: 19.9999,
      }).success,
    ).toBe(true);
  });

  it("rejects zero, negative and excessive precision", () => {
    expect(
      setStoreSkuPriceBodySchema.safeParse({
        storeId: "st1",
        skuId: "sku1",
        unitPrice: 0,
      }).success,
    ).toBe(false);
    expect(
      setStoreSkuPriceBodySchema.safeParse({
        storeId: "st1",
        skuId: "sku1",
        unitPrice: -1,
      }).success,
    ).toBe(false);
    expect(
      setStoreSkuPriceBodySchema.safeParse({
        storeId: "st1",
        skuId: "sku1",
        unitPrice: 1.00001,
      }).success,
    ).toBe(false);
  });

  it("requires storeId and skuId for lookup and clear", () => {
    expect(pricingLookupQuerySchema.safeParse({ storeId: "st1" }).success).toBe(
      false,
    );
    expect(
      clearStoreSkuPriceBodySchema.safeParse({ skuId: "sku1" }).success,
    ).toBe(false);
  });
});
