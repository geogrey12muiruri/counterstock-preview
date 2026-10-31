import { describe, expect, it } from "vitest";
import {
  effectivePlan,
  entitlementsForSubscription,
  isBillingPlanId,
  isPaidPlan,
  PLAN_ENTITLEMENTS,
} from "@/lib/billing/plans";

describe("billing plans", () => {
  it("recognizes plan ids", () => {
    expect(isBillingPlanId("free")).toBe(true);
    expect(isBillingPlanId("standard")).toBe(true);
    expect(isBillingPlanId("business")).toBe(true);
    expect(isBillingPlanId("premium")).toBe(false);
  });

  it("marks paid plans", () => {
    expect(isPaidPlan("free")).toBe(false);
    expect(isPaidPlan("standard")).toBe(true);
    expect(isPaidPlan("business")).toBe(true);
  });

  it("free limits are one store and two organization seats", () => {
    expect(PLAN_ENTITLEMENTS.free.maxStores).toBe(1);
    expect(PLAN_ENTITLEMENTS.free.maxSeats).toBe(2);
    expect(PLAN_ENTITLEMENTS.standard.maxStores).toBeNull();
    expect(PLAN_ENTITLEMENTS.business.maxSeats).toBeNull();
  });

  it("downgrades non-active paid subscriptions to free entitlements", () => {
    expect(effectivePlan("business", "active")).toBe("business");
    expect(effectivePlan("standard", "trialing")).toBe("standard");
    expect(effectivePlan("standard", "past_due")).toBe("free");
    expect(effectivePlan("business", "canceled")).toBe("free");
    expect(entitlementsForSubscription("business", "past_due").maxStores).toBe(
      1,
    );
  });
});
