/**
 * Slice 4 — Organization A / B catalogue isolation.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  categoryFindMany,
  categoryFindFirst,
  categoryCreate,
  categoryUpdate,
  productFindMany,
  productFindFirst,
  productCreate,
  productUpdate,
  skuFindFirst,
  skuUpdate,
  storeFindUnique,
  warehouseFindUnique,
  configFindUnique,
  configUpsert,
  priceFindUnique,
  priceUpsert,
  priceDelete,
  orgMemberFindMany,
  orgMemberFindUnique,
  storeMemberFindUnique,
  transaction,
} = vi.hoisted(() => ({
  categoryFindMany: vi.fn(),
  categoryFindFirst: vi.fn(),
  categoryCreate: vi.fn(),
  categoryUpdate: vi.fn(),
  productFindMany: vi.fn(),
  productFindFirst: vi.fn(),
  productCreate: vi.fn(),
  productUpdate: vi.fn(),
  skuFindFirst: vi.fn(),
  skuUpdate: vi.fn(),
  storeFindUnique: vi.fn(),
  warehouseFindUnique: vi.fn(),
  configFindUnique: vi.fn(),
  configUpsert: vi.fn(),
  priceFindUnique: vi.fn(),
  priceUpsert: vi.fn(),
  priceDelete: vi.fn(),
  orgMemberFindMany: vi.fn(),
  orgMemberFindUnique: vi.fn(),
  storeMemberFindUnique: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    category: {
      findMany: categoryFindMany,
      findFirst: categoryFindFirst,
      create: categoryCreate,
      update: categoryUpdate,
    },
    product: {
      findMany: productFindMany,
      findFirst: productFindFirst,
      create: productCreate,
      update: productUpdate,
    },
    sku: { findFirst: skuFindFirst, update: skuUpdate },
    store: { findUnique: storeFindUnique },
    warehouse: { findUnique: warehouseFindUnique },
    productStoreConfiguration: {
      findUnique: configFindUnique,
      upsert: configUpsert,
    },
    storeSkuSellPrice: {
      findUnique: priceFindUnique,
      upsert: priceUpsert,
      delete: priceDelete,
    },
    organizationMember: {
      findMany: orgMemberFindMany,
      findUnique: orgMemberFindUnique,
    },
    storeMember: { findUnique: storeMemberFindUnique },
    $transaction: transaction,
  },
}));

const { cookieOrg } = vi.hoisted(() => ({
  cookieOrg: { value: undefined as string | undefined },
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: () => (cookieOrg.value ? { value: cookieOrg.value } : undefined),
    set: vi.fn(),
  })),
}));

vi.mock("@/server/catalogue/sku-usage", () => ({
  findUsedSkuIds: vi.fn(async () => new Set<string>()),
  isSkuUsed: vi.fn(async () => false),
}));

import {
  listCategories,
  updateCategory,
  createCategory,
} from "@/server/catalogue/category-service";
import {
  listProducts,
  updateProduct,
  createProduct,
} from "@/server/catalogue/product-service";
import { enableProductForStore } from "@/server/catalogue/store-config-service";
import {
  setStoreSkuPrice,
  resolveSellingPrice,
} from "@/server/pricing/pricing-service";
import { loadMutationContext } from "@/server/inventory/inventory-commands";
import { assertSameOrganization } from "@/server/catalogue/catalogue-access";

const ORG_A = "org_a";
const ORG_B = "org_b";
const STORE_A = "store_a";
const STORE_B = "store_b";
const CAT_A = "cat_a";
const CAT_B = "cat_b";
const PROD_A = "prod_a";
const PROD_B = "prod_b";
const SKU_A = "sku_a";
const SKU_B = "sku_b";

const ownerA = { id: "owner_a", role: "admin" as const };

function mockOrgMembership(
  userId: string,
  organizationId: string,
  role: "OWNER" | "ADMIN" | "OPERATOR" = "OWNER",
) {
  orgMemberFindMany.mockResolvedValue([
    {
      id: `om_${userId}`,
      userId,
      organizationId,
      role,
      status: "active",
      organization: {
        id: organizationId,
        status: "active",
        subscription: { plan: "business", status: "active" },
      },
    },
  ]);
  orgMemberFindUnique.mockResolvedValue({
    id: `om_${userId}`,
    userId,
    organizationId,
    role,
    status: "active",
    organization: { status: "active" },
  });
}

describe("assertSameOrganization", () => {
  it("A Store + A SKU valid; A Store + B SKU rejected", () => {
    expect(assertSameOrganization(ORG_A, ORG_A)).toBe(true);
    expect(assertSameOrganization(ORG_A, ORG_B)).toBe(false);
  });
});

describe("Categories — org isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOrgMembership(ownerA.id, ORG_A);
    storeFindUnique.mockResolvedValue({ id: STORE_A, organizationId: ORG_A });
  });

  it("A can list A categories only", async () => {
    categoryFindMany.mockResolvedValue([
      {
        id: CAT_A,
        name: "A Cat",
        parentId: null,
        status: "active",
        sortOrder: 0,
        parent: null,
        _count: { products: 0 },
      },
    ]);
    const result = await listCategories(ownerA, { storeId: STORE_A });
    expect(result.ok).toBe(true);
    expect(categoryFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: ORG_A }),
      }),
    );
  });

  it("A cannot update B category", async () => {
    categoryFindFirst.mockResolvedValue(null);
    const result = await updateCategory(ownerA, CAT_B, {
      storeId: STORE_A,
      name: "Hijack",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
    expect(categoryUpdate).not.toHaveBeenCalled();
  });

  it("A cannot attach B category to A product", async () => {
    categoryFindFirst.mockResolvedValue(null); // B category not in A
    productFindFirst.mockResolvedValue({
      id: PROD_A,
      organizationId: ORG_A,
      status: "draft",
      sku: { id: SKU_A, code: "A-1" },
    });
    const result = await updateProduct(ownerA, PROD_A, {
      storeId: STORE_A,
      categoryId: CAT_B,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(400);
  });
});

describe("Products — org isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOrgMembership(ownerA.id, ORG_A);
    storeFindUnique.mockResolvedValue({
      id: STORE_A,
      organizationId: ORG_A,
    });
  });

  it("A lists only A products", async () => {
    productFindMany.mockResolvedValue([]);
    await listProducts(ownerA, { storeId: STORE_A, showAll: true });
    expect(productFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: ORG_A }),
      }),
    );
  });

  it("A cannot update B product", async () => {
    productFindFirst.mockResolvedValue(null);
    const result = await updateProduct(ownerA, PROD_B, {
      storeId: STORE_A,
      name: "Stolen",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
  });

  it("create rejects foreign category id", async () => {
    categoryFindFirst.mockResolvedValue(null);
    skuFindFirst.mockResolvedValue(null);
    const result = await createProduct(ownerA, {
      name: "Widget",
      type: "stocked",
      trackingPolicy: "none",
      quantityMode: "discrete",
      isStockable: true,
      isSellable: true,
      isPurchasable: true,
      activate: true,
      categoryId: CAT_B,
      storeId: STORE_A,
      enableForStore: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(400);
  });
});

describe("Store config + pricing — cross-tenant SKU rejected", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOrgMembership(ownerA.id, ORG_A);
  });

  it("A cannot configure B product in A store", async () => {
    storeFindUnique.mockResolvedValue({
      id: STORE_A,
      organizationId: ORG_A,
    });
    // loadProductInOrganization returns null for B product
    productFindFirst.mockResolvedValue(null);
    const result = await enableProductForStore(ownerA, PROD_B, {
      storeId: STORE_A,
      enabled: true,
      salesEnabled: true,
      purchasingEnabled: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
    expect(configUpsert).not.toHaveBeenCalled();
  });

  it("A cannot price B SKU", async () => {
    storeFindUnique.mockResolvedValue({
      id: STORE_A,
      organizationId: ORG_A,
    });
    skuFindFirst.mockResolvedValue(null);
    const result = await setStoreSkuPrice(ownerA, {
      storeId: STORE_A,
      skuId: SKU_B,
      unitPrice: 9.99,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
    expect(priceUpsert).not.toHaveBeenCalled();
  });

  it("A cannot resolve price for B SKU", async () => {
    storeFindUnique.mockResolvedValue({
      id: STORE_A,
      organizationId: ORG_A,
    });
    skuFindFirst.mockResolvedValue(null);
    const result = await resolveSellingPrice(ownerA, STORE_A, SKU_B);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
  });
});

describe("Inventory — warehouse × SKU org alignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("A warehouse + B SKU is rejected", async () => {
    warehouseFindUnique.mockResolvedValue({
      id: "wh_a",
      storeId: STORE_A,
      status: "active",
      store: { organizationId: ORG_A },
    });
    skuFindFirst.mockResolvedValue(null);
    await expect(loadMutationContext("wh_a", SKU_B)).rejects.toMatchObject({
      code: "SKU_NOT_FOUND",
    });
  });

  it("A warehouse + A SKU is valid", async () => {
    warehouseFindUnique.mockResolvedValue({
      id: "wh_a",
      storeId: STORE_A,
      status: "active",
      store: { organizationId: ORG_A },
    });
    skuFindFirst.mockResolvedValue({
      id: SKU_A,
      organizationId: ORG_A,
      productId: PROD_A,
      product: {
        status: "active",
        type: "stocked",
        isStockable: true,
      },
    });
    configFindUnique.mockResolvedValue({ enabled: true });
    const ctx = await loadMutationContext("wh_a", SKU_A);
    expect(ctx.sku.id).toBe(SKU_A);
  });
});

describe("Adversarial — forged org / store selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("forged storeId for org B fails closed for A owner listing", async () => {
    // Membership only in A; resolveStoreAccess needs membership for B store
    orgMemberFindMany.mockResolvedValue([
      {
        id: "om_a",
        userId: ownerA.id,
        organizationId: ORG_A,
        role: "OWNER",
        status: "active",
        organization: {
          id: ORG_A,
          status: "active",
          subscription: { plan: "business", status: "active" },
        },
      },
    ]);
    // When store B is requested, resolveStoreAccess looks up store then membership for B
    storeFindUnique.mockResolvedValue({
      id: STORE_B,
      organizationId: ORG_B,
    });
    orgMemberFindUnique.mockResolvedValue(null);

    const result = await listProducts(ownerA, {
      storeId: STORE_B,
      showAll: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(404);
      expect(result.code).toBe("STORE_NOT_FOUND");
    }
    expect(productFindMany).not.toHaveBeenCalled();
  });

  it("mutations without a store fail with STORE_REQUIRED (no cookie fallback)", async () => {
    mockOrgMembership(ownerA.id, ORG_A);
    cookieOrg.value = ORG_A;
    try {
      const result = await updateProduct(ownerA, PROD_A, {
        storeId: "",
        name: "X",
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe(400);
        expect(result.code).toBe("STORE_REQUIRED");
      }
      expect(productFindFirst).not.toHaveBeenCalled();
    } finally {
      cookieOrg.value = undefined;
    }
  });

  it("org cookie for A + store from B edits B's product (store is authoritative)", async () => {
    const both = [ORG_A, ORG_B].map((organizationId) => ({
      id: `om_${organizationId}`,
      userId: ownerA.id,
      organizationId,
      role: "OWNER",
      status: "active",
      organization: {
        id: organizationId,
        status: "active",
        subscription: { plan: "business", status: "active" },
      },
    }));
    orgMemberFindMany.mockResolvedValue(both);
    orgMemberFindUnique.mockResolvedValue({
      id: "om_b",
      userId: ownerA.id,
      organizationId: ORG_B,
      role: "OWNER",
      status: "active",
      organization: { status: "active" },
    });
    storeFindUnique.mockResolvedValue({ id: STORE_B, organizationId: ORG_B });
    cookieOrg.value = ORG_A;
    productFindFirst.mockResolvedValue({
      id: PROD_B,
      organizationId: ORG_B,
      status: "draft",
      type: "stocked",
      isStockable: true,
      trackingPolicy: "none",
      sku: { id: SKU_B, code: "B-1" },
    });
    productUpdate.mockResolvedValue({
      id: PROD_B,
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
      sku: { id: SKU_B, code: "B-1" },
    });
    transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: vi.fn(async () => []),
        product: {
          findUniqueOrThrow: vi.fn(async () => ({
            status: "draft",
            type: "stocked",
            trackingPolicy: "none",
          })),
          update: productUpdate,
        },
      }),
    );
    try {
      const result = await updateProduct(ownerA, PROD_B, {
        storeId: STORE_B,
        name: "Renamed",
      });
      expect(result.ok).toBe(true);
      expect(productFindFirst.mock.calls[0]![0].where).toEqual({
        id: PROD_B,
        organizationId: ORG_B,
      });
    } finally {
      cookieOrg.value = undefined;
    }
  });

  it("createCategory does not accept client organizationId", async () => {
    mockOrgMembership(ownerA.id, ORG_A);
    storeFindUnique.mockResolvedValue({ id: STORE_A, organizationId: ORG_A });
    categoryFindMany.mockResolvedValue([]);
    categoryCreate.mockResolvedValue({
      id: "new",
      name: "Tools",
      parentId: null,
      status: "active",
      sortOrder: 0,
      parent: null,
      _count: { products: 0 },
    });
    await createCategory(ownerA, {
      storeId: STORE_A,
      name: "Tools",
      parentId: null,
      organizationId: ORG_B,
    } as Parameters<typeof createCategory>[1]);
    expect(categoryCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ organizationId: ORG_A }),
      }),
    );
  });
});
