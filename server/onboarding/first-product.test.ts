import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  resolveCatalogueContext,
  requireOrganizationContext,
  createProduct,
  applyProductLifecycle,
  initializeOpeningStock,
  warehouseFindFirst,
} = vi.hoisted(() => ({
  resolveCatalogueContext: vi.fn(),
  requireOrganizationContext: vi.fn(),
  createProduct: vi.fn(),
  applyProductLifecycle: vi.fn(),
  initializeOpeningStock: vi.fn(),
  warehouseFindFirst: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: { warehouse: { findFirst: warehouseFindFirst } },
}));

vi.mock("@/server/catalogue/catalogue-context", () => ({
  resolveCatalogueContext,
}));

vi.mock("@/server/tenancy/organization-context", () => ({
  requireOrganizationContext,
}));

vi.mock("@/server/catalogue/product-service", () => ({
  createProduct,
}));

vi.mock("@/server/catalogue/product-lifecycle-service", () => ({
  applyProductLifecycle,
}));

vi.mock("@/server/inventory/inventory-commands", () => ({
  initializeOpeningStock,
}));

import {
  createFirstProductForOnboarding,
  OPENING_STOCK_QUANTITY_MESSAGE,
} from "@/server/onboarding/first-product";

const actor = { id: "u1", role: "user" as const };

function catalogueContext(organizationId: string, organizationRole = "OWNER") {
  return {
    ok: true,
    organizationId,
    storeId: "storeA",
    canWrite: true,
    context: {
      userId: "u1",
      organizationId,
      membershipId: "m1",
      organizationRole,
      organizationStatus: "active",
      entitlements: { plan: "free", maxStores: 1, maxSeats: 2, subscriptionStatus: "active" },
    },
  };
}

const draftProduct = {
  id: "p1",
  name: "Coca-Cola",
  description: null,
  type: "stocked",
  status: "draft",
  categoryId: null,
  categoryName: null,
  trackingPolicy: "none",
  isStockable: true,
  isSellable: true,
  isPurchasable: true,
  skuId: "sku1",
  skuCode: "PRD-COCA-COLA",
  storeEnabled: true,
  salesEnabled: true,
  purchasingEnabled: true,
};

function allowAs(role: "OWNER" | "ADMIN" | "OPERATOR" = "OWNER") {
  if (role === "OPERATOR") {
    resolveCatalogueContext.mockResolvedValue({
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Forbidden",
    });
    return;
  }
  resolveCatalogueContext.mockResolvedValue(catalogueContext("orgA", role));
}

function expectNoWrites() {
  expect(createProduct).not.toHaveBeenCalled();
  expect(applyProductLifecycle).not.toHaveBeenCalled();
  expect(initializeOpeningStock).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.clearAllMocks();
  allowAs("OWNER");
  createProduct.mockResolvedValue({ ok: true, product: draftProduct });
  applyProductLifecycle.mockResolvedValue({ ok: true, status: "active" });
  warehouseFindFirst.mockResolvedValue({ id: "whA" });
  initializeOpeningStock.mockResolvedValue({
    ok: true,
    balanceId: "b1",
    warehouseId: "whA",
    skuId: "sku1",
    quantityBefore: 0,
    quantityAfter: 50,
    quantityDelta: 50,
    movementId: "mv1",
  });
});

describe("input validation happens before any access check or write", () => {
  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects opening stock %s",
    async (quantity) => {
      const result = await createFirstProductForOnboarding(actor, "storeA", {
        name: "Coca-Cola",
        openingStockQuantity: quantity,
      });
      expect(result).toEqual({
        ok: false,
        status: 400,
        code: "VALIDATION_FAILED",
        error: OPENING_STOCK_QUANTITY_MESSAGE,
      });
      expect(resolveCatalogueContext).not.toHaveBeenCalled();
      expectNoWrites();
    },
  );

  it("rejects a blank product name", async () => {
    const result = await createFirstProductForOnboarding(actor, "storeA", {
      name: "   ",
    });
    expect(result).toMatchObject({ ok: false, status: 400 });
    expectNoWrites();
  });
});

describe("store → organization authority", () => {
  it("inaccessible, foreign or unknown store → 404 before any write", async () => {
    resolveCatalogueContext.mockResolvedValue({
      ok: false,
      status: 404,
      code: "STORE_NOT_FOUND",
      error: "Store not found.",
    });
    const result = await createFirstProductForOnboarding(actor, "storeX", {
      name: "Coca-Cola",
      openingStockQuantity: 5,
    });
    expect(result).toEqual({
      ok: false,
      status: 404,
      code: "STORE_NOT_FOUND",
      error: "Store not found.",
    });
    expect(resolveCatalogueContext).toHaveBeenCalledWith(actor, {
      storeId: "storeX",
      explicitOrganizationId: null,
      need: "catalog.write",
    });
    expect(warehouseFindFirst).not.toHaveBeenCalled();
    expectNoWrites();
  });

  it("operator without catalogue write → 403 before any write", async () => {
    allowAs("OPERATOR");
    const result = await createFirstProductForOnboarding(actor, "storeA", {
      name: "Coca-Cola",
    });
    expect(result).toMatchObject({ ok: false, status: 403 });
    expectNoWrites();
  });

  it("never consults the organization cookie", async () => {
    requireOrganizationContext.mockResolvedValue({
      ok: true,
      context: { organizationId: "orgB" },
    });
    const result = await createFirstProductForOnboarding(actor, "storeA", {
      name: "Coca-Cola",
    });
    expect(result).toMatchObject({ ok: true, product: { id: "p1" } });
    expect(requireOrganizationContext).not.toHaveBeenCalled();
  });

  it.each(["OWNER", "ADMIN"] as const)("%s can create the first product", async (role) => {
    allowAs(role);
    const result = await createFirstProductForOnboarding(actor, "storeA", {
      name: "Coca-Cola",
    });
    expect(result).toMatchObject({ ok: true, product: { id: "p1" } });
  });
});

describe("product lifecycle composition", () => {
  it("creates with schema defaults, enabled for the store, generated SKU, then activates in the same store", async () => {
    const result = await createFirstProductForOnboarding(actor, "storeA", {
      name: "  Coca-Cola  ",
    });

    expect(createProduct).toHaveBeenCalledTimes(1);
    const [, body] = createProduct.mock.calls[0]!;
    expect(body).toMatchObject({
      name: "Coca-Cola",
      storeId: "storeA",
      enableForStore: true,
      type: "stocked",
      isStockable: true,
      trackingPolicy: "none",
      isSellable: true,
      isPurchasable: true,
    });
    expect(body.skuCode).toBeUndefined();
    expect(applyProductLifecycle).toHaveBeenCalledWith(actor, "p1", {
      storeId: "storeA",
      action: "activate",
    });
    expect(result).toEqual({
      ok: true,
      product: { ...draftProduct, status: "active" },
      openingStock: { status: "skipped" },
    });
  });

  it.each([undefined, null])("opening stock %s → skipped, no stock command", async (q) => {
    const result = await createFirstProductForOnboarding(actor, "storeA", {
      name: "Coca-Cola",
      openingStockQuantity: q,
    });
    expect(result).toMatchObject({ ok: true, openingStock: { status: "skipped" } });
    expect(warehouseFindFirst).not.toHaveBeenCalled();
    expect(initializeOpeningStock).not.toHaveBeenCalled();
  });

  it("propagates createProduct failures without activating", async () => {
    createProduct.mockResolvedValue({
      ok: false,
      status: 409,
      code: "SKU_CODE_TAKEN",
      error: "SKU code already in use.",
    });
    const result = await createFirstProductForOnboarding(actor, "storeA", {
      name: "Coca-Cola",
      openingStockQuantity: 5,
    });
    expect(result).toEqual({
      ok: false,
      status: 409,
      code: "SKU_CODE_TAKEN",
      error: "SKU code already in use.",
    });
    expect(applyProductLifecycle).not.toHaveBeenCalled();
    expect(initializeOpeningStock).not.toHaveBeenCalled();
  });

  it("activation failure reports the draft product id and skips stock", async () => {
    applyProductLifecycle.mockResolvedValue({
      ok: false,
      status: 404,
      code: "PRODUCT_NOT_FOUND",
      error: "Product not found.",
    });
    const result = await createFirstProductForOnboarding(actor, "storeA", {
      name: "Coca-Cola",
      openingStockQuantity: 5,
    });
    expect(result).toEqual({
      ok: false,
      status: 404,
      code: "PRODUCT_NOT_FOUND",
      error: "Product not found.",
      productId: "p1",
    });
    expect(initializeOpeningStock).not.toHaveBeenCalled();
  });
});

describe("opening stock", () => {
  it("initializes on the store's active main warehouse for the new SKU", async () => {
    const result = await createFirstProductForOnboarding(actor, "storeA", {
      name: "Coca-Cola",
      openingStockQuantity: 50,
    });
    expect(warehouseFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { storeId: "storeA", type: "main", status: "active" },
      }),
    );
    expect(initializeOpeningStock).toHaveBeenCalledWith(actor, {
      warehouseId: "whA",
      skuId: "sku1",
      quantity: 50,
    });
    expect(result).toMatchObject({
      ok: true,
      product: { status: "active" },
      openingStock: {
        status: "initialized",
        warehouseId: "whA",
        movementId: "mv1",
        quantity: 50,
      },
    });
  });

  it("stock failure keeps the product milestone and reports stock separately", async () => {
    initializeOpeningStock.mockResolvedValue({
      ok: false,
      status: 409,
      code: "WAREHOUSE_INACTIVE",
      error: "Warehouse is inactive; stock mutations blocked.",
    });
    const result = await createFirstProductForOnboarding(actor, "storeA", {
      name: "Coca-Cola",
      openingStockQuantity: 50,
    });
    expect(result).toEqual({
      ok: true,
      product: { ...draftProduct, status: "active" },
      openingStock: {
        status: "failed",
        error: "Warehouse is inactive; stock mutations blocked.",
        warehouseId: "whA",
      },
    });
    expect(createProduct).toHaveBeenCalledTimes(1);
  });

  it("no active main warehouse → product succeeds, stock failed without a command", async () => {
    warehouseFindFirst.mockResolvedValue(null);
    const result = await createFirstProductForOnboarding(actor, "storeA", {
      name: "Coca-Cola",
      openingStockQuantity: 50,
    });
    expect(result).toMatchObject({
      ok: true,
      product: { status: "active" },
      openingStock: { status: "failed", warehouseId: null },
    });
    expect(initializeOpeningStock).not.toHaveBeenCalled();
  });
});
