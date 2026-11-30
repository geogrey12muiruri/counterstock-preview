import { describe, expect, it } from "vitest";
import {
  describeWarehouseDeactivationBlockers,
  warehouseDeactivationBlockers,
  type WarehouseOpenWork,
} from "@/server/inventory/warehouse-deactivation";

function emptyWork(
  overrides: Partial<WarehouseOpenWork> = {},
): WarehouseOpenWork {
  return {
    reservedBalanceRows: 0,
    reservedQuantityTotal: 0,
    salesOrders: { draft: 0, confirmed: 0 },
    purchaseOrders: { ordered: 0, partiallyReceived: 0 },
    transfers: { draft: 0, inTransit: 0 },
    ...overrides,
  };
}

describe("warehouseDeactivationBlockers (G24)", () => {
  it("allows deactivation when no open commitments exist", () => {
    expect(warehouseDeactivationBlockers(emptyWork())).toEqual([]);
  });

  it("does not treat on-hand-only stock as a blocker (not in D-G24 set)", () => {
    // On-hand is intentionally absent from WarehouseOpenWork.
    expect(warehouseDeactivationBlockers(emptyWork())).toEqual([]);
  });

  it("blocks confirmed sales and reserved stock", () => {
    const work = emptyWork({
      reservedBalanceRows: 2,
      reservedQuantityTotal: 5,
      salesOrders: { draft: 0, confirmed: 1 },
    });
    expect(warehouseDeactivationBlockers(work)).toEqual([
      "RESERVED_STOCK",
      "CONFIRMED_SALES_ORDERS",
    ]);
  });

  it("blocks draft sales orders (D-G24 recommended sub-decision)", () => {
    expect(
      warehouseDeactivationBlockers(
        emptyWork({ salesOrders: { draft: 3, confirmed: 0 } }),
      ),
    ).toEqual(["DRAFT_SALES_ORDERS"]);
  });

  it("blocks open purchase orders and transfers", () => {
    const work = emptyWork({
      purchaseOrders: { ordered: 1, partiallyReceived: 2 },
      transfers: { draft: 1, inTransit: 1 },
    });
    expect(warehouseDeactivationBlockers(work)).toEqual([
      "ORDERED_PURCHASE_ORDERS",
      "PARTIALLY_RECEIVED_PURCHASE_ORDERS",
      "DRAFT_TRANSFERS",
      "IN_TRANSIT_TRANSFERS",
    ]);
  });

  it("describes blockers for operator-facing messages", () => {
    const work = emptyWork({
      salesOrders: { draft: 0, confirmed: 2 },
      transfers: { draft: 0, inTransit: 1 },
    });
    const blockers = warehouseDeactivationBlockers(work);
    expect(describeWarehouseDeactivationBlockers(work, blockers)).toContain(
      "2 confirmed sales order(s)",
    );
    expect(describeWarehouseDeactivationBlockers(work, blockers)).toContain(
      "1 in-transit transfer(s)",
    );
  });
});
