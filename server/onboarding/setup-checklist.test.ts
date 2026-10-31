import { beforeEach, describe, expect, it, vi } from "vitest";

const { warehouseCount, storeMemberCount, configCount, movementCount } =
  vi.hoisted(() => ({
    warehouseCount: vi.fn(),
    storeMemberCount: vi.fn(),
    configCount: vi.fn(),
    movementCount: vi.fn(),
  }));

vi.mock("@/server/db/client", () => ({
  prisma: {
    warehouse: { count: warehouseCount },
    storeMember: { count: storeMemberCount },
    productStoreConfiguration: { count: configCount },
    stockMovement: { count: movementCount },
  },
}));

import { getStoreSetupChecklist } from "@/server/onboarding/setup-checklist";

function counts(c: {
  warehouses?: number;
  members?: number;
  activeEnabled?: number;
  openings?: number;
}) {
  warehouseCount.mockResolvedValue(c.warehouses ?? 1);
  storeMemberCount.mockResolvedValue(c.members ?? 1);
  configCount.mockResolvedValue(c.activeEnabled ?? 0);
  movementCount.mockResolvedValue(c.openings ?? 0);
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

  it("stock counts only this store's OPENING_STOCK for products enabled here", async () => {
    counts({});
    await getStoreSetupChecklist("st1");
    expect(movementCount).toHaveBeenCalledWith({
      where: {
        movementType: "OPENING_STOCK",
        warehouse: { storeId: "st1" },
        sku: {
          product: {
            storeConfigs: { some: { storeId: "st1", enabled: true } },
          },
        },
      },
    });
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
    counts({ activeEnabled: 0, openings: 0 });
    const c = await getStoreSetupChecklist("st1");
    expect(c.recommendedNext?.id).toBe("catalogue");
    expect(c.completedCount).toBe(1);
  });

  it("catalogue complete, stock incomplete → next is stock", async () => {
    counts({ activeEnabled: 1, openings: 0 });
    const c = await getStoreSetupChecklist("st1");
    expect(c.steps.find((s) => s.id === "catalogue")?.done).toBe(true);
    expect(c.recommendedNext?.id).toBe("stock");
  });

  it("catalogue and stock complete → next is team", async () => {
    counts({ activeEnabled: 1, openings: 1, members: 1 });
    const c = await getStoreSetupChecklist("st1");
    expect(c.recommendedNext?.id).toBe("team");
    expect(c.allDone).toBe(false);
  });

  it("everything complete → no next step, allDone", async () => {
    counts({ activeEnabled: 3, openings: 2, members: 2 });
    const c = await getStoreSetupChecklist("st1");
    expect(c.recommendedNext).toBeNull();
    expect(c.allDone).toBe(true);
    expect(c.completedCount).toBe(c.total);
  });

  it("no active warehouse → next is warehouse", async () => {
    counts({ warehouses: 0, activeEnabled: 1, openings: 1 });
    const c = await getStoreSetupChecklist("st1");
    expect(c.recommendedNext?.id).toBe("warehouse");
  });
});
