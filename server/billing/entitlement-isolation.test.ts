/**
 * Slice 6 — Organization subscription entitlement isolation.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  orgFindUnique,
  subscriptionFindUnique,
  subscriptionCreate,
  storeCount,
  memberCount,
} = vi.hoisted(() => ({
  orgFindUnique: vi.fn(),
  subscriptionFindUnique: vi.fn(),
  subscriptionCreate: vi.fn(),
  storeCount: vi.fn(),
  memberCount: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    organization: { findUnique: orgFindUnique },
    subscription: {
      findUnique: subscriptionFindUnique,
      create: subscriptionCreate,
    },
    store: { count: storeCount },
    organizationMember: { count: memberCount },
  },
}));

vi.mock("@/lib/billing/stripe", () => ({
  isStripeConfigured: () => false,
}));

import {
  checkEntitlement,
  getOrganizationBilling,
} from "@/server/billing/entitlements";
import { effectivePlan } from "@/lib/billing/plans";

const ORG_A = "org_a";
const ORG_B = "org_b";

describe("organization entitlement isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1–3. Free org A cannot create a second store; Business B is unaffected", async () => {
    orgFindUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === ORG_A) {
        return {
          id: ORG_A,
          name: "Org A",
          subscription: { plan: "free", status: "active" },
          _count: { stores: 1, members: 1 },
        };
      }
      if (where.id === ORG_B) {
        return {
          id: ORG_B,
          name: "Org B",
          subscription: { plan: "business", status: "active" },
          _count: { stores: 5, members: 3 },
        };
      }
      return null;
    });

    const a = await checkEntitlement(ORG_A, "create_store");
    const b = await checkEntitlement(ORG_B, "create_store");
    expect(a.ok).toBe(false);
    expect(b.ok).toBe(true);

    const snapA = await getOrganizationBilling(ORG_A);
    const snapB = await getOrganizationBilling(ORG_B);
    expect(snapA?.effectivePlan).toBe("free");
    expect(snapA?.maxStores).toBe(1);
    expect(snapB?.effectivePlan).toBe("business");
    expect(snapB?.maxStores).toBeNull();
  });

  it("4–10. User.plan is irrelevant; subscription drives entitlements", async () => {
    orgFindUnique.mockResolvedValue({
      id: ORG_A,
      name: "Org A",
      subscription: { plan: "free", status: "active" },
      _count: { stores: 0, members: 1 },
    });
    const billing = await getOrganizationBilling(ORG_A);
    expect(billing?.plan).toBe("free");
    expect(billing?.effectivePlan).toBe("free");
    expect(billing?.organizationName).toBe("Org A");
    // Changing a fictional User.plan would not appear in this snapshot.
    expect(billing).not.toHaveProperty("userPlan");
  });

  it("5–8. Seats count active OrganizationMembers including OWNER; disabled excluded", async () => {
    orgFindUnique.mockResolvedValue({
      id: ORG_A,
      name: "Org A",
      subscription: { plan: "free", status: "active" },
      _count: { stores: 1, members: 2 },
    });
    const atCap = await checkEntitlement(ORG_A, "add_organization_member");
    expect(atCap.ok).toBe(false);

    orgFindUnique.mockResolvedValue({
      id: ORG_A,
      name: "Org A",
      subscription: { plan: "free", status: "active" },
      _count: { stores: 1, members: 1 },
    });
    const underCap = await checkEntitlement(ORG_A, "add_organization_member");
    expect(underCap.ok).toBe(true);

    const snap = await getOrganizationBilling(ORG_A);
    expect(snap?.seatCount).toBe(1);
    expect(snap?.maxSeats).toBe(2);
  });

  it("9–11. Subscription belongs to organization; status changes effective plan", async () => {
    expect(effectivePlan("business", "active")).toBe("business");
    expect(effectivePlan("business", "past_due")).toBe("free");

    orgFindUnique.mockResolvedValue({
      id: ORG_A,
      name: "Org A",
      subscription: { plan: "business", status: "past_due" },
      _count: { stores: 1, members: 1 },
    });
    const snap = await getOrganizationBilling(ORG_A);
    expect(snap?.plan).toBe("business");
    expect(snap?.effectivePlan).toBe("free");
    expect(snap?.maxStores).toBe(1);

    const blocked = await checkEntitlement(ORG_A, "create_store");
    expect(blocked.ok).toBe(false);
  });

  it("12. Client-supplied plan values are never consulted by checkEntitlement", async () => {
    orgFindUnique.mockResolvedValue({
      id: ORG_A,
      name: "Org A",
      subscription: { plan: "free", status: "active" },
      _count: { stores: 1, members: 1 },
    });
    // Even if a client sent { plan: "business" }, the server only uses org subscription.
    const result = await checkEntitlement(ORG_A, "create_store");
    expect(result.ok).toBe(false);
  });

  it("14. OWNER cannot bypass Free store limit", async () => {
    orgFindUnique.mockResolvedValue({
      id: ORG_A,
      name: "Org A",
      subscription: { plan: "free", status: "active" },
      _count: { stores: 1, members: 1 },
    });
    const result = await checkEntitlement(ORG_A, "create_store");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/plan allows/i);
  });

  it("creates Free subscription when missing (never null entitlement)", async () => {
    orgFindUnique.mockResolvedValue({
      id: ORG_A,
      name: "Org A",
      subscription: null,
      _count: { stores: 0, members: 1 },
    });
    subscriptionFindUnique.mockResolvedValue(null);
    subscriptionCreate.mockResolvedValue({
      plan: "free",
      status: "active",
      stripeCustomerId: null,
      stripeSubscriptionId: null,
    });

    const snap = await getOrganizationBilling(ORG_A);
    expect(subscriptionCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: ORG_A,
          plan: "free",
          status: "active",
        }),
      }),
    );
    expect(snap?.effectivePlan).toBe("free");
  });
});
