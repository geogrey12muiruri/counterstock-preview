import { describe, expect, it, vi, beforeEach } from "vitest";

const {
  getOrganizationBilling,
  storeFindMany,
  storeFindFirst,
  organizationMemberFindMany,
  userFindUnique,
  skuFindFirst,
  skuFindUnique,
  warehouseFindFirst,
  stockMovementFindFirst,
} = vi.hoisted(() => ({
  getOrganizationBilling: vi.fn(),
  storeFindMany: vi.fn(),
  storeFindFirst: vi.fn(),
  organizationMemberFindMany: vi.fn(),
  userFindUnique: vi.fn(),
  skuFindFirst: vi.fn(),
  skuFindUnique: vi.fn(),
  warehouseFindFirst: vi.fn(),
  stockMovementFindFirst: vi.fn(),
}));

vi.mock("@/server/billing/entitlements", () => ({
  getOrganizationBilling,
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    store: { findMany: storeFindMany, findFirst: storeFindFirst },
    organizationMember: { findMany: organizationMemberFindMany },
    user: { findUnique: userFindUnique },
    sku: { findFirst: skuFindFirst, findUnique: skuFindUnique },
    warehouse: { findFirst: warehouseFindFirst },
    stockMovement: { findFirst: stockMovementFindFirst },
  },
}));

import { buildStageSnapshot } from "@/server/setup-agent/stage-proposal";

describe("buildStageSnapshot catalogue / opening stock", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getOrganizationBilling.mockResolvedValue({
      plan: "standard",
      effectivePlan: "standard",
      maxStores: null,
      maxSeats: null,
      storeCount: 1,
      seatCount: 1,
    });
  });

  it("blocks catalogue imports over 500 rows", async () => {
    storeFindFirst.mockResolvedValue({ id: "st1" });
    const header = "name,sku\n";
    const rows = Array.from({ length: 501 }, (_, i) => `Item ${i},SKU-${i}`).join(
      "\n",
    );
    const snapshot = await buildStageSnapshot({
      organizationId: "org1",
      organizationName: "Acme",
      version: 1,
      workflowStage: "catalogue",
      sessionId: "sess1",
      requirements: {
        stores: [],
        assignments: [],
        prices: [],
        openingStock: [],
        catalogue: {
          storeId: "st1",
          csvText: header + rows,
          activate: true,
          enableForStore: true,
          createMissingCategories: true,
        },
      },
    });
    expect(snapshot.actions).toHaveLength(0);
    expect(snapshot.blocked.some((b) => b.code === "CATALOGUE_TOO_MANY_ROWS")).toBe(
      true,
    );
  });

  it("blocks opening stock for inactive products", async () => {
    storeFindFirst.mockResolvedValue({ id: "st1" });
    skuFindFirst.mockResolvedValue({ id: "sku1", code: "ABC" });
    skuFindUnique.mockResolvedValue({
      product: { status: "draft", name: "Draft" },
    });
    const snapshot = await buildStageSnapshot({
      organizationId: "org1",
      organizationName: "Acme",
      version: 2,
      workflowStage: "opening_stock",
      sessionId: "sess1",
      requirements: {
        stores: [],
        assignments: [],
        prices: [],
        openingStock: [
          { storeId: "st1", skuCode: "ABC", quantity: 5 },
        ],
      },
    });
    expect(snapshot.actions).toHaveLength(0);
    expect(
      snapshot.blocked.some((b) => b.code === "OPENING_PRODUCT_NOT_ACTIVE"),
    ).toBe(true);
  });

  it("builds a price action when SKU resolves", async () => {
    storeFindFirst.mockResolvedValue({ id: "st1" });
    skuFindFirst.mockResolvedValue({ id: "sku1", code: "ABC" });
    const snapshot = await buildStageSnapshot({
      organizationId: "org1",
      organizationName: "Acme",
      version: 3,
      workflowStage: "pricing",
      sessionId: "sess1",
      requirements: {
        stores: [],
        assignments: [],
        prices: [{ storeId: "st1", skuCode: "ABC", unitPrice: 12.5 }],
        openingStock: [],
      },
    });
    expect(snapshot.actions).toHaveLength(1);
    expect(snapshot.actions[0]?.type).toBe("set_store_sku_price");
  });
});
