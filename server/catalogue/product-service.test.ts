import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  findFirstSku,
  findFirstProduct,
  findFirstCategory,
  productCreate,
  productUpdate,
  skuUpdate,
  transaction,
} = vi.hoisted(() => ({
  findFirstSku: vi.fn(),
  findFirstProduct: vi.fn(),
  findFirstCategory: vi.fn(),
  productCreate: vi.fn(),
  productUpdate: vi.fn(),
  skuUpdate: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    sku: { findFirst: findFirstSku, update: skuUpdate },
    product: {
      findFirst: findFirstProduct,
      create: productCreate,
      update: productUpdate,
    },
    category: { findFirst: findFirstCategory },
    $transaction: transaction,
  },
}));

vi.mock("@/server/catalogue/catalogue-context", () => ({
  resolveCatalogueContext: vi.fn(),
}));

vi.mock("@/server/catalogue/catalogue-access", () => ({
  loadCategoryInOrganization: vi.fn(),
  loadProductInOrganization: vi.fn(),
}));

vi.mock("@/server/catalogue/sku-usage", () => ({
  findUsedSkuIds: vi.fn(async () => new Set<string>()),
  isSkuUsed: vi.fn(async () => false),
}));

vi.mock("@/server/catalogue/sku-lock", () => ({
  lockSkusForUpdate: vi.fn(async () => undefined),
}));

const { loadSkuOpenWorkMock } = vi.hoisted(() => ({ loadSkuOpenWorkMock: vi.fn() }));
vi.mock("@/server/catalogue/product-open-work", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/catalogue/product-open-work")>()),
  loadSkuOpenWork: loadSkuOpenWorkMock,
}));

const {
  skuHasFractionalBalancesMock,
  skuHasFractionalOpenLineQuantitiesMock,
} = vi.hoisted(() => ({
  skuHasFractionalBalancesMock: vi.fn(),
  skuHasFractionalOpenLineQuantitiesMock: vi.fn(),
}));
vi.mock("@/server/catalogue/quantity-policy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/catalogue/quantity-policy")>()),
  skuHasFractionalBalances: skuHasFractionalBalancesMock,
  skuHasFractionalOpenLineQuantities: skuHasFractionalOpenLineQuantitiesMock,
}));

const noOpenWork = {
  onHand: 0,
  reserved: 0,
  salesOrders: { draft: 0, confirmed: 0 },
  purchaseOrders: { draft: 0, ordered: 0, partiallyReceived: 0 },
  transfers: { draft: 0, inTransit: 0 },
};

import { resolveCatalogueContext } from "@/server/catalogue/catalogue-context";
import { loadCategoryInOrganization } from "@/server/catalogue/catalogue-access";
import { isSkuUsed } from "@/server/catalogue/sku-usage";
import { lockSkusForUpdate } from "@/server/catalogue/sku-lock";
import {
  changeSkuCode,
  createProduct,
  updateProduct,
} from "@/server/catalogue/product-service";

const writer = { id: "u1", role: "user" };
const reader = { id: "u2", role: "client" };

const orgContext = {
  userId: writer.id,
  organizationId: "org1",
  membershipId: "om1",
  organizationRole: "OWNER" as const,
  organizationStatus: "active" as const,
  entitlements: {
    plan: "business" as const,
    maxStores: null,
    maxSeats: null,
    subscriptionStatus: "active",
  },
};

const okCtx = {
  ok: true as const,
  context: orgContext,
  organizationId: "org1",
  storeId: "st1",
  canWrite: true,
};

const baseCreate = {
  type: "stocked" as const,
  trackingPolicy: "none" as const,
  quantityMode: "discrete" as const,
  isStockable: true,
  isSellable: true,
  isPurchasable: true,
  storeId: "st1",
  enableForStore: true,
  /** Unit tests exercise create without lifecycle; API/form default activate via Zod. */
  activate: false,
};

describe("createProduct", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolveCatalogueContext).mockResolvedValue(okCtx);
    vi.mocked(loadCategoryInOrganization).mockResolvedValue(null);
    findFirstSku.mockResolvedValue(null);
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        product: { create: productCreate },
      }),
    );
  });

  it("rejects without catalogue write and returns the resolver code", async () => {
    vi.mocked(resolveCatalogueContext).mockResolvedValue({
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Forbidden",
    });
    const result = await createProduct(reader, { ...baseCreate, name: "X" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
      expect(result.code).toBe("FORBIDDEN");
    }
    expect(resolveCatalogueContext).toHaveBeenCalledWith(reader, {
      storeId: "st1",
      need: "catalog.write",
    });
  });

  it("creates product + sku in one transaction, enabled in the store", async () => {
    productCreate.mockResolvedValue({
      id: "p1",
      name: "Headphones",
      description: null,
      type: "stocked",
      brand: null,
      unitLabel: null,
      quantityMode: "discrete",
      status: "draft",
      categoryId: null,
      category: null,
      trackingPolicy: "none",
      isStockable: true,
      isSellable: true,
      isPurchasable: true,
      sku: { id: "s1", code: "PRD-HEADPHONES" },
      storeConfigs: [],
    });

    const result = await createProduct(writer, {
      ...baseCreate,
      name: "Headphones",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.product.skuCode).toBe("PRD-HEADPHONES");
    }
    const data = productCreate.mock.calls[0]![0].data;
    expect(data.organizationId).toBe("org1");
    expect(data.storeConfigs.create.storeId).toBe("st1");
  });

  it("does not enable in the store when enableForStore is false", async () => {
    productCreate.mockResolvedValue({
      id: "p1",
      name: "X",
      description: null,
      type: "stocked",
      brand: null,
      unitLabel: null,
      quantityMode: "discrete",
      status: "draft",
      categoryId: null,
      category: null,
      trackingPolicy: "none",
      isStockable: true,
      isSellable: true,
      isPurchasable: true,
      sku: { id: "s1", code: "PRD-X" },
      storeConfigs: [],
    });
    await createProduct(writer, {
      ...baseCreate,
      name: "X",
      enableForStore: false,
    });
    expect(productCreate.mock.calls[0]![0].data.storeConfigs).toBeUndefined();
  });

  it("archived category → CATEGORY_ARCHIVED", async () => {
    vi.mocked(loadCategoryInOrganization).mockResolvedValue({
      id: "c1",
      organizationId: "org1",
      status: "archived",
      parentId: null,
      name: "Old",
    });
    const result = await createProduct(writer, {
      ...baseCreate,
      name: "X",
      categoryId: "c1",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("CATEGORY_ARCHIVED");
  });
});

describe("updateProduct / sku", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolveCatalogueContext).mockResolvedValue(okCtx);
    vi.mocked(loadCategoryInOrganization).mockResolvedValue(null);
    loadSkuOpenWorkMock.mockResolvedValue(noOpenWork);
    skuHasFractionalBalancesMock.mockResolvedValue(false);
    skuHasFractionalOpenLineQuantitiesMock.mockResolvedValue(false);
    // Under the SKU lock the product is re-read; tests set it via findFirstProduct.
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        product: {
          findUniqueOrThrow: async () => findFirstProduct.mock.results.at(-1)?.value,
          update: productUpdate,
        },
      }),
    );
  });

  it("updates metadata when draft, resolving org from the store", async () => {
    findFirstProduct.mockResolvedValue({
      id: "p1",
      organizationId: "org1",
      status: "draft",
      type: "stocked",
      isStockable: true,
      trackingPolicy: "none",
      isSellable: true,
      isPurchasable: true,
      sku: { id: "s1", code: "A" },
    });
    productUpdate.mockResolvedValue({
      id: "p1",
      name: "Renamed",
      description: null,
      type: "stocked",
      status: "draft",
      categoryId: null,
      category: null,
      trackingPolicy: "none",
      isStockable: true,
      isSellable: true,
      isPurchasable: true,
      sku: { id: "s1", code: "A" },
    });
    const result = await updateProduct(writer, "p1", {
      storeId: "st1",
      name: "Renamed",
    });
    expect(result.ok).toBe(true);
    expect(resolveCatalogueContext).toHaveBeenCalledWith(writer, {
      storeId: "st1",
      need: "catalog.write",
    });
    expect(findFirstProduct.mock.calls[0]![0].where).toEqual({
      id: "p1",
      organizationId: "org1",
    });
  });

  it("derives isStockable from the next type and rejects a contradicting value", async () => {
    findFirstProduct.mockResolvedValue({
      id: "p1",
      organizationId: "org1",
      status: "draft",
      type: "stocked",
      isStockable: true,
      trackingPolicy: "lot",
      isSellable: true,
      isPurchasable: true,
      sku: { id: "s1", code: "A" },
    });
    productUpdate.mockResolvedValue({
      id: "p1",
      name: "A",
      description: null,
      type: "non_stocked",
      status: "draft",
      categoryId: null,
      category: null,
      trackingPolicy: "none",
      isStockable: false,
      isSellable: true,
      isPurchasable: true,
      sku: { id: "s1", code: "A" },
    });

    const toNonStocked = await updateProduct(writer, "p1", {
      storeId: "st1",
      type: "non_stocked",
    });
    expect(toNonStocked.ok).toBe(true);
    expect(productUpdate.mock.calls[0]![0].data).toMatchObject({
      type: "non_stocked",
      isStockable: false,
      trackingPolicy: "none",
    });

    productUpdate.mockClear();
    const contradiction = await updateProduct(writer, "p1", {
      storeId: "st1",
      isStockable: false,
    });
    expect(contradiction).toMatchObject({
      ok: false,
      status: 400,
      code: "VALIDATION_FAILED",
    });
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("a type change is checked under the SKU lock and blocked by open work (D-3)", async () => {
    findFirstProduct.mockResolvedValue({
      id: "p1",
      organizationId: "org1",
      status: "active",
      type: "stocked",
      trackingPolicy: "none",
      quantityMode: "discrete",
      sku: { id: "s1", code: "A" },
    });
    loadSkuOpenWorkMock.mockResolvedValue({
      ...noOpenWork,
      onHand: 3,
      salesOrders: { draft: 1, confirmed: 1 },
    });
    const result = await updateProduct(writer, "p1", { storeId: "st1", type: "non_stocked" });
    expect(result).toMatchObject({
      ok: false,
      status: 409,
      code: "TYPE_CHANGE_BLOCKED",
      details: { blockers: ["ON_HAND_STOCK", "CONFIRMED_SALES_ORDERS"] },
    });
    expect(lockSkusForUpdate).toHaveBeenCalledWith(expect.anything(), ["s1"]);
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("blocks measured → discrete when fractional balances exist (no silent rounding)", async () => {
    findFirstProduct.mockResolvedValue({
      id: "p1",
      organizationId: "org1",
      status: "active",
      type: "stocked",
      trackingPolicy: "none",
      quantityMode: "measured",
      sku: { id: "s1", code: "A" },
    });
    skuHasFractionalBalancesMock.mockResolvedValue(true);
    const result = await updateProduct(writer, "p1", {
      storeId: "st1",
      quantityMode: "discrete",
    });
    expect(result).toMatchObject({
      ok: false,
      status: 409,
      code: "QUANTITY_MODE_CHANGE_BLOCKED",
      details: { fractionalBalances: true, fractionalOpenLines: false },
    });
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("blocks measured → discrete when open document lines are fractional", async () => {
    findFirstProduct.mockResolvedValue({
      id: "p1",
      organizationId: "org1",
      status: "active",
      type: "stocked",
      trackingPolicy: "none",
      quantityMode: "measured",
      sku: { id: "s1", code: "A" },
    });
    skuHasFractionalOpenLineQuantitiesMock.mockResolvedValue(true);
    const result = await updateProduct(writer, "p1", {
      storeId: "st1",
      quantityMode: "discrete",
    });
    expect(result).toMatchObject({
      ok: false,
      status: 409,
      code: "QUANTITY_MODE_CHANGE_BLOCKED",
      details: { fractionalBalances: false, fractionalOpenLines: true },
    });
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("allows measured → discrete when all balances and open lines are whole units", async () => {
    findFirstProduct.mockResolvedValue({
      id: "p1",
      organizationId: "org1",
      status: "active",
      type: "stocked",
      trackingPolicy: "none",
      quantityMode: "measured",
      sku: { id: "s1", code: "A" },
    });
    productUpdate.mockResolvedValue({
      id: "p1",
      name: "Cable",
      description: null,
      brand: null,
      unitLabel: "m",
      quantityMode: "discrete",
      type: "stocked",
      status: "active",
      categoryId: null,
      category: null,
      trackingPolicy: "none",
      isStockable: true,
      isSellable: true,
      isPurchasable: true,
      sku: { id: "s1", code: "A" },
    });
    const result = await updateProduct(writer, "p1", {
      storeId: "st1",
      quantityMode: "discrete",
    });
    expect(result.ok).toBe(true);
    expect(productUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ quantityMode: "discrete" }),
      }),
    );
  });

  it("status is re-checked under the SKU lock", async () => {
    findFirstProduct.mockResolvedValueOnce({
      id: "p1",
      organizationId: "org1",
      status: "active",
      type: "stocked",
      trackingPolicy: "none",
      quantityMode: "discrete",
      sku: { id: "s1", code: "A" },
    });
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        product: {
          findUniqueOrThrow: async () => ({
            status: "discontinued",
            type: "stocked",
            trackingPolicy: "none",
            quantityMode: "discrete",
          }),
          update: productUpdate,
        },
      }),
    );
    const result = await updateProduct(writer, "p1", { storeId: "st1", name: "X" });
    expect(result).toMatchObject({ ok: false, code: "PRODUCT_NOT_EDITABLE" });
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("product in another organization → PRODUCT_NOT_FOUND", async () => {
    findFirstProduct.mockResolvedValue(null);
    const result = await updateProduct(writer, "p1", {
      storeId: "st1",
      name: "Renamed",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(404);
      expect(result.code).toBe("PRODUCT_NOT_FOUND");
    }
  });

  describe("changeSkuCode", () => {
    const productFindUniqueOrThrow = vi.fn();
    const tx = {
      product: { findUniqueOrThrow: productFindUniqueOrThrow },
      sku: { update: skuUpdate },
    };

    beforeEach(() => {
      findFirstProduct.mockResolvedValue({
        id: "p1",
        organizationId: "org1",
        status: "draft",
        sku: { id: "s1", code: "OLD" },
      });
      productFindUniqueOrThrow.mockResolvedValue({ status: "draft" });
      skuUpdate.mockResolvedValue({ code: "NEW" });
      vi.mocked(isSkuUsed).mockResolvedValue(false);
      transaction.mockImplementation(async (fn: (t: unknown) => unknown) => fn(tx));
    });

    it("updates an unused SKU after locking it, inside one transaction", async () => {
      const result = await changeSkuCode(writer, "p1", { storeId: "st1", code: "NEW" });
      expect(result).toEqual({ ok: true, skuCode: "NEW" });
      expect(lockSkusForUpdate).toHaveBeenCalledWith(tx, ["s1"]);
      expect(isSkuUsed).toHaveBeenCalledWith(tx, "s1");
      expect(skuUpdate).toHaveBeenCalledWith({ where: { id: "s1" }, data: { code: "NEW" } });
      const lockOrder = vi.mocked(lockSkusForUpdate).mock.invocationCallOrder[0]!;
      const usageOrder = vi.mocked(isSkuUsed).mock.invocationCallOrder[0]!;
      expect(lockOrder).toBeLessThan(usageOrder);
    });

    it("used SKU → 409 SKU_CODE_LOCKED without writing", async () => {
      vi.mocked(isSkuUsed).mockResolvedValue(true);
      const result = await changeSkuCode(writer, "p1", { storeId: "st1", code: "NEW" });
      expect(result).toMatchObject({ ok: false, status: 409, code: "SKU_CODE_LOCKED" });
      expect(skuUpdate).not.toHaveBeenCalled();
    });

    it("status re-checked under the lock → PRODUCT_NOT_EDITABLE", async () => {
      productFindUniqueOrThrow.mockResolvedValue({ status: "discontinued" });
      const result = await changeSkuCode(writer, "p1", { storeId: "st1", code: "NEW" });
      expect(result).toMatchObject({ ok: false, status: 400, code: "PRODUCT_NOT_EDITABLE" });
      expect(skuUpdate).not.toHaveBeenCalled();
    });

    it("duplicate code → 409 SKU_CODE_TAKEN", async () => {
      skuUpdate.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
      const result = await changeSkuCode(writer, "p1", { storeId: "st1", code: "NEW" });
      expect(result).toMatchObject({ ok: false, status: 409, code: "SKU_CODE_TAKEN" });
    });
  });
});
