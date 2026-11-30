import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  canInStoreMock,
  denyMock,
  findUniqueWh,
  countWh,
  updateWh,
  assessMock,
} = vi.hoisted(() => ({
  canInStoreMock: vi.fn(),
  denyMock: vi.fn(),
  findUniqueWh: vi.fn(),
  countWh: vi.fn(),
  updateWh: vi.fn(),
  assessMock: vi.fn(),
}));

vi.mock("@/server/tenancy/store-access", () => ({
  canInStore: canInStoreMock,
}));

vi.mock("@/server/tenancy/operational-access", () => ({
  denyIfCannotAccessStore: denyMock,
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    warehouse: {
      findUnique: findUniqueWh,
      count: countWh,
      update: updateWh,
    },
  },
}));

vi.mock("@/server/inventory/warehouse-deactivation", () => ({
  assessWarehouseDeactivation: assessMock,
}));

import {
  deleteWarehouse,
  updateWarehouse,
} from "@/server/inventory/warehouse-service";

const actor = { id: "u1", role: "admin" as const };

const activeWh = {
  id: "w1",
  storeId: "st1",
  name: "Main",
  code: "MAIN",
  type: "main",
  address: null,
  status: "active",
};

describe("warehouse deactivation (G24 service)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    denyMock.mockResolvedValue({ ok: true });
    findUniqueWh.mockResolvedValue(activeWh);
    countWh.mockResolvedValue(2);
    assessMock.mockResolvedValue({
      work: {
        reservedBalanceRows: 0,
        reservedQuantityTotal: 0,
        salesOrders: { draft: 0, confirmed: 0 },
        purchaseOrders: { ordered: 0, partiallyReceived: 0 },
        transfers: { draft: 0, inTransit: 0 },
      },
      blockers: [],
      blocked: false,
      message: null,
    });
    updateWh.mockResolvedValue({ ...activeWh, status: "inactive" });
  });

  it("deleteWarehouse blocks when open commitments exist", async () => {
    assessMock.mockResolvedValue({
      work: {
        reservedBalanceRows: 0,
        reservedQuantityTotal: 0,
        salesOrders: { draft: 0, confirmed: 1 },
        purchaseOrders: { ordered: 0, partiallyReceived: 0 },
        transfers: { draft: 0, inTransit: 0 },
      },
      blockers: ["CONFIRMED_SALES_ORDERS"],
      blocked: true,
      message:
        "Cannot deactivate warehouse while open commitments remain: 1 confirmed sales order(s). Resolve them, then try again.",
    });

    const result = await deleteWarehouse(actor, "w1");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(409);
    expect(result.code).toBe("WAREHOUSE_HAS_OPEN_COMMITMENTS");
    expect(result.blockers).toEqual(["CONFIRMED_SALES_ORDERS"]);
    expect(updateWh).not.toHaveBeenCalled();
  });

  it("updateWarehouse to inactive uses the same commitment gate", async () => {
    assessMock.mockResolvedValue({
      work: {
        reservedBalanceRows: 1,
        reservedQuantityTotal: 4,
        salesOrders: { draft: 0, confirmed: 0 },
        purchaseOrders: { ordered: 0, partiallyReceived: 0 },
        transfers: { draft: 0, inTransit: 0 },
      },
      blockers: ["RESERVED_STOCK"],
      blocked: true,
      message: "Cannot deactivate warehouse while open commitments remain: 4 reserved across 1 balance row(s). Resolve them, then try again.",
    });

    const result = await updateWarehouse(actor, "w1", { status: "inactive" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("WAREHOUSE_HAS_OPEN_COMMITMENTS");
    expect(updateWh).not.toHaveBeenCalled();
  });

  it("deleteWarehouse succeeds when clear and not last active", async () => {
    const result = await deleteWarehouse(actor, "w1");
    expect(result.ok).toBe(true);
    expect(updateWh).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: "inactive" },
      }),
    );
  });

  it("still rejects deactivating the last active warehouse", async () => {
    countWh.mockResolvedValue(1);
    const result = await deleteWarehouse(actor, "w1");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(400);
    expect(result.code).toBe("LAST_ACTIVE_WAREHOUSE");
    expect(assessMock).not.toHaveBeenCalled();
  });

  it("idempotent when already inactive", async () => {
    findUniqueWh.mockResolvedValue({ ...activeWh, status: "inactive" });
    const result = await deleteWarehouse(actor, "w1");
    expect(result.ok).toBe(true);
    expect(assessMock).not.toHaveBeenCalled();
    expect(updateWh).not.toHaveBeenCalled();
  });
});
