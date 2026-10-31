import { describe, expect, it } from "vitest";
import {
  archiveBlockers,
  describeBlockers,
  typeChangeBlockers,
  type SkuOpenWork,
} from "@/server/catalogue/product-open-work";

const none: SkuOpenWork = {
  onHand: 0,
  reserved: 0,
  salesOrders: { draft: 0, confirmed: 0 },
  purchaseOrders: { draft: 0, ordered: 0, partiallyReceived: 0 },
  transfers: { draft: 0, inTransit: 0 },
};

const each: Array<[string, SkuOpenWork]> = [
  ["ON_HAND_STOCK", { ...none, onHand: 1 }],
  ["RESERVED_STOCK", { ...none, reserved: 1 }],
  ["DRAFT_SALES_ORDERS", { ...none, salesOrders: { draft: 1, confirmed: 0 } }],
  ["CONFIRMED_SALES_ORDERS", { ...none, salesOrders: { draft: 0, confirmed: 1 } }],
  ["DRAFT_PURCHASE_ORDERS", { ...none, purchaseOrders: { draft: 1, ordered: 0, partiallyReceived: 0 } }],
  ["ORDERED_PURCHASE_ORDERS", { ...none, purchaseOrders: { draft: 0, ordered: 1, partiallyReceived: 0 } }],
  [
    "PARTIALLY_RECEIVED_PURCHASE_ORDERS",
    { ...none, purchaseOrders: { draft: 0, ordered: 0, partiallyReceived: 1 } },
  ],
  ["DRAFT_TRANSFERS", { ...none, transfers: { draft: 1, inTransit: 0 } }],
  ["IN_TRANSIT_TRANSFERS", { ...none, transfers: { draft: 0, inTransit: 1 } }],
];

describe("archive blockers (spec §7.4)", () => {
  it("nothing open → archivable", () => {
    expect(archiveBlockers(none)).toEqual([]);
  });

  for (const [blocker, work] of each) {
    it(`${blocker} alone blocks archive`, () => {
      expect(archiveBlockers(work)).toEqual([blocker]);
    });
  }

  it("describes every blocker without internal identifiers", () => {
    const work = { ...none, onHand: 4, reserved: 2, salesOrders: { draft: 0, confirmed: 1 } };
    expect(describeBlockers(work, archiveBlockers(work))).toBe(
      "4 on hand, 2 reserved, 1 confirmed sales order(s)",
    );
  });
});

describe("type change blockers (plan §5.8, D-3)", () => {
  it("same type never blocks", () => {
    expect(typeChangeBlockers({ ...none, onHand: 5 }, "stocked", "stocked")).toEqual([]);
  });

  it("stocked → non_stocked: stock, confirmed SOs, open POs, any open transfer; not drafts SO/PO", () => {
    const blocking = [
      "ON_HAND_STOCK",
      "RESERVED_STOCK",
      "CONFIRMED_SALES_ORDERS",
      "ORDERED_PURCHASE_ORDERS",
      "PARTIALLY_RECEIVED_PURCHASE_ORDERS",
      "DRAFT_TRANSFERS",
      "IN_TRANSIT_TRANSFERS",
    ];
    for (const [blocker, work] of each) {
      expect(typeChangeBlockers(work, "stocked", "non_stocked"), blocker).toEqual(
        blocking.includes(blocker) ? [blocker] : [],
      );
    }
  });

  it("non_stocked → stocked: confirmed SOs and open POs only", () => {
    const blocking = [
      "CONFIRMED_SALES_ORDERS",
      "ORDERED_PURCHASE_ORDERS",
      "PARTIALLY_RECEIVED_PURCHASE_ORDERS",
    ];
    for (const [blocker, work] of each) {
      expect(typeChangeBlockers(work, "non_stocked", "stocked"), blocker).toEqual(
        blocking.includes(blocker) ? [blocker] : [],
      );
    }
  });
});
