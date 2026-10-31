import { describe, expect, it } from "vitest";
import {
  attentionSignalTotal,
  buildOverviewSignals,
} from "@/components/overview/OverviewAttentionSection";
import {
  countAttentionSignals,
  type OverviewDomainCounts,
} from "@/server/overview/overview-dashboard-query";

describe("countAttentionSignals", () => {
  it("sums all domain attention counters", () => {
    const counts: OverviewDomainCounts = {
      zeroStock: 2,
      lowStock: 3,
      draftOrders: 1,
      confirmedOrders: 4,
      draftPurchaseOrders: 0,
      openPurchaseOrders: 2,
      draftTransfers: 1,
      inTransitTransfers: 2,
    };
    expect(countAttentionSignals(counts)).toBe(15);
  });

  it("returns zero when the store is clear", () => {
    expect(
      countAttentionSignals({
        zeroStock: 0,
        lowStock: 0,
        draftOrders: 0,
        confirmedOrders: 0,
        draftPurchaseOrders: 0,
        openPurchaseOrders: 0,
        draftTransfers: 0,
        inTransitTransfers: 0,
      }),
    ).toBe(0);
  });
});

describe("buildOverviewSignals", () => {
  const counts: OverviewDomainCounts = {
    zeroStock: 1,
    lowStock: 2,
    draftOrders: 0,
    confirmedOrders: 1,
    draftPurchaseOrders: 0,
    openPurchaseOrders: 0,
    draftTransfers: 0,
    inTransitTransfers: 0,
  };

  it("orders sales work ahead of stock alerts", () => {
    const signals = buildOverviewSignals(counts, {
      canReadStock: true,
      canReadOrders: true,
      canReadPurchasing: false,
    });
    expect(signals.map((s) => s.label)).toEqual([
      "Open orders",
      "Stock alerts",
      "In transit",
    ]);
  });

  it("sums only actionable metrics for attention", () => {
    const signals = buildOverviewSignals(counts, {
      canReadStock: true,
      canReadOrders: true,
      canReadPurchasing: false,
    });
    // open orders 1 + stock alerts 3 + in transit 0
    expect(attentionSignalTotal(signals)).toBe(4);
  });
});
