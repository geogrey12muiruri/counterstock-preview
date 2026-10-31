import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  findFirstProduct,
  findUniqueConfig,
  upsertConfig,
  updateConfig,
} = vi.hoisted(() => ({
  findFirstProduct: vi.fn(),
  findUniqueConfig: vi.fn(),
  upsertConfig: vi.fn(),
  updateConfig: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    product: { findFirst: findFirstProduct },
    productStoreConfiguration: {
      findUnique: findUniqueConfig,
      upsert: upsertConfig,
      update: updateConfig,
    },
  },
}));

vi.mock("@/server/catalogue/catalogue-context", () => ({
  resolveCatalogueContext: vi.fn(),
}));

vi.mock("@/server/catalogue/catalogue-access", () => ({
  loadProductInOrganization: vi.fn(),
}));

import { resolveCatalogueContext } from "@/server/catalogue/catalogue-context";
import { loadProductInOrganization } from "@/server/catalogue/catalogue-access";
import {
  enableProductForStore,
  updateProductStoreConfiguration,
} from "@/server/catalogue/store-config-service";

const operator = { id: "op1", role: "user" };
const outsider = { id: "x1", role: "user" };

const orgContext = {
  userId: operator.id,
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

const storeNotFound = {
  ok: false as const,
  status: 404,
  code: "STORE_NOT_FOUND" as const,
  error: "Store not found.",
};

describe("enableProductForStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolveCatalogueContext).mockResolvedValue(okCtx);
    vi.mocked(loadProductInOrganization).mockResolvedValue({
      id: "p1",
      organizationId: "org1",
      status: "active",
      categoryId: null,
    });
    upsertConfig.mockResolvedValue({
      id: "c1",
      productId: "p1",
      storeId: "st1",
      enabled: true,
      salesEnabled: true,
      purchasingEnabled: true,
      reorderPoint: null,
      reorderQuantity: null,
    });
  });

  it("denies when the actor has no access to the store", async () => {
    vi.mocked(resolveCatalogueContext).mockResolvedValue(storeNotFound);
    const result = await enableProductForStore(outsider, "p1", {
      storeId: "st1",
      enabled: true,
      salesEnabled: true,
      purchasingEnabled: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(404);
      expect(result.code).toBe("STORE_NOT_FOUND");
    }
    expect(upsertConfig).not.toHaveBeenCalled();
  });

  it("product outside the store's organization → PRODUCT_NOT_FOUND", async () => {
    vi.mocked(loadProductInOrganization).mockResolvedValue(null);
    const result = await enableProductForStore(operator, "p1", {
      storeId: "st1",
      enabled: true,
      salesEnabled: true,
      purchasingEnabled: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("PRODUCT_NOT_FOUND");
    expect(loadProductInOrganization).toHaveBeenCalledWith("p1", "org1");
    expect(upsertConfig).not.toHaveBeenCalled();
  });

  it("upserts when the resolver allows", async () => {
    const result = await enableProductForStore(operator, "p1", {
      storeId: "st1",
      enabled: true,
      salesEnabled: true,
      purchasingEnabled: true,
    });
    expect(result.ok).toBe(true);
    expect(upsertConfig).toHaveBeenCalled();
    expect(resolveCatalogueContext).toHaveBeenCalledWith(operator, {
      storeId: "st1",
      need: "catalog.write",
    });
  });
});

describe("updateProductStoreConfiguration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolveCatalogueContext).mockResolvedValue(okCtx);
    vi.mocked(loadProductInOrganization).mockResolvedValue({
      id: "p1",
      organizationId: "org1",
      status: "active",
      categoryId: null,
    });
  });

  it("denies cross-store configuration", async () => {
    vi.mocked(resolveCatalogueContext).mockResolvedValue(storeNotFound);
    const result = await updateProductStoreConfiguration(
      outsider,
      "p1",
      "st1",
      { storeId: "st1", enabled: false },
    );
    expect(result.ok).toBe(false);
    expect(updateConfig).not.toHaveBeenCalled();
  });

  it("not enabled in store → NOT_ENABLED_IN_STORE", async () => {
    findUniqueConfig.mockResolvedValue(null);
    const result = await updateProductStoreConfiguration(
      operator,
      "p1",
      "st1",
      { storeId: "st1", enabled: false },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("NOT_ENABLED_IN_STORE");
  });

  it("updates when allowed", async () => {
    findUniqueConfig.mockResolvedValue({
      id: "c1",
      productId: "p1",
      storeId: "st1",
    });
    updateConfig.mockResolvedValue({
      id: "c1",
      productId: "p1",
      storeId: "st1",
      enabled: false,
      salesEnabled: true,
      purchasingEnabled: true,
      reorderPoint: null,
      reorderQuantity: null,
    });
    const result = await updateProductStoreConfiguration(
      operator,
      "p1",
      "st1",
      { storeId: "st1", enabled: false },
    );
    expect(result.ok).toBe(true);
    expect(updateConfig.mock.calls[0]![0].data).toEqual({ enabled: false });
  });
});
