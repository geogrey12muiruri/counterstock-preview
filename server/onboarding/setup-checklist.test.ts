import { beforeEach, describe, expect, it, vi } from "vitest";

const { warehouseCount, storeMemberCount, configCount, assessReady } =
  vi.hoisted(() => ({
    warehouseCount: vi.fn(),
    storeMemberCount: vi.fn(),
    configCount: vi.fn(),
    assessReady: vi.fn(),
  }));

vi.mock("@/server/db/client", () => ({
  prisma: {
    warehouse: { count: warehouseCount },
    storeMember: { count: storeMemberCount },
    productStoreConfiguration: { count: configCount },
  },
}));

vi.mock("@/server/onboarding/inventory-readiness", () => ({
  assessInventoryReadiness: assessReady,
}));

import { getStoreSetupChecklist } from "@/server/onboarding/setup-checklist";

function counts(c: {
  warehouses?: number;
  members?: number;
  activeEnabled?: number;
  inventoryReady?: boolean;
}) {
  warehouseCount.mockResolvedValue(c.warehouses ?? 1);
  storeMemberCount.mockResolvedValue(c.members ?? 1);
  configCount.mockResolvedValue(c.activeEnabled ?? 0);
  assessReady.mockResolvedValue({
    storeId: "st1",
    ready: c.inventoryReady ?? false,
    hasActiveMainWarehouse: true,
    hasEnabledActiveProduct: (c.activeEnabled ?? 0) >= 1,
    hasQualifyingOpeningStock: c.inventoryReady ?? false,
    satisfiedBy: c.inventoryReady ? "direct_opening" : null,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getStoreSetupChecklist queries", () => {
  it("catalogue counts only enabled configs of active products in this store", async () => {
    counts({});
    await getStoreSetupChecklist("st1");
    expect(configCount).toHaveBeenCalledWith({
      where: { storeId: "st1", enabled: true, product: { status: "active" } },
    });
  });

  it("stock step uses shared Milestone B assessInventoryReadiness", async () => {
    counts({});
    await getStoreSetupChecklist("st1");
    expect(assessReady).toHaveBeenCalledWith("st1");
  });
});

describe("getStoreSetupChecklist steps and recommendedNext", () => {
  it("keeps the step order warehouse → catalogue → stock → team", async () => {
    counts({});
    const c = await getStoreSetupChecklist("st1");
    expect(c.steps.map((s) => s.id)).toEqual([
      "warehouse",
      "catalogue",
      "stock",
      "team",
    ]);
  });

  it("catalogue incomplete → next is catalogue", async () => {
    counts({ activeEnabled: 0, inventoryReady: false });
    const c = await getStoreSetupChecklist("st1");
    expect(c.recommendedNext?.id).toBe("catalogue");
    expect(c.completedCount).toBe(1);
  });

  it("catalogue complete, stock incomplete → next is stock", async () => {
    counts({ activeEnabled: 1, inventoryReady: false });
    const c = await getStoreSetupChecklist("st1");
    expect(c.steps.find((s) => s.id === "catalogue")?.done).toBe(true);
    expect(c.recommendedNext?.id).toBe("stock");
  });

  it("catalogue and stock complete → next is team", async () => {
    counts({ activeEnabled: 1, inventoryReady: true, members: 1 });
    const c = await getStoreSetupChecklist("st1");
    expect(c.recommendedNext?.id).toBe("team");
    expect(c.allDone).toBe(false);
  });

  it("everything complete → no next step, allDone", async () => {
    counts({ activeEnabled: 3, inventoryReady: true, members: 2 });
    const c = await getStoreSetupChecklist("st1");
    expect(c.recommendedNext).toBeNull();
    expect(c.allDone).toBe(true);
    expect(c.completedCount).toBe(c.total);
  });

  it("no active warehouse → next is warehouse", async () => {
    counts({ warehouses: 0, activeEnabled: 1, inventoryReady: true });
    const c = await getStoreSetupChecklist("st1");
    expect(c.recommendedNext?.id).toBe("warehouse");
  });

  it("18. stock.done mirrors assessInventoryReadiness.ready", async () => {
    counts({ activeEnabled: 1, inventoryReady: false });
    expect(
      (await getStoreSetupChecklist("st1")).steps.find((s) => s.id === "stock")
        ?.done,
    ).toBe(false);

    counts({ activeEnabled: 1, inventoryReady: true });
    expect(
      (await getStoreSetupChecklist("st1")).steps.find((s) => s.id === "stock")
        ?.done,
    ).toBe(true);
  });
});
