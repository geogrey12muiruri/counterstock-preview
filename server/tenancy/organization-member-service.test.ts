/**
 * Organization member status vs seat entitlement.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  requireOrganizationContextMock,
  memberFindUnique,
  memberCount,
  memberUpdate,
} = vi.hoisted(() => ({
  requireOrganizationContextMock: vi.fn(),
  memberFindUnique: vi.fn(),
  memberCount: vi.fn(),
  memberUpdate: vi.fn(),
}));

vi.mock("@/server/tenancy/organization-context", () => ({
  requireOrganizationContext: requireOrganizationContextMock,
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    organizationMember: {
      findUnique: memberFindUnique,
      count: memberCount,
      update: memberUpdate,
      findMany: vi.fn(),
    },
  },
}));

import { setOrganizationMemberStatus } from "@/server/tenancy/organization-member-service";

const owner = { id: "owner_a", role: "admin" as const };

describe("organization member seat status", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireOrganizationContextMock.mockResolvedValue({
      ok: true,
      context: {
        userId: owner.id,
        organizationId: "org_a",
        membershipId: "m1",
        organizationRole: "OWNER",
        organizationStatus: "active",
        entitlements: {
          plan: "free",
          maxStores: 1,
          maxSeats: 2,
          subscriptionStatus: "active",
        },
      },
    });
  });

  it("disables a non-owner member (frees a seat)", async () => {
    memberFindUnique.mockResolvedValue({
      id: "om1",
      role: "OPERATOR",
      status: "active",
      user: { id: "u2", name: "Op", email: "op@x.test" },
    });
    memberUpdate.mockResolvedValue({
      id: "om1",
      role: "OPERATOR",
      status: "disabled",
      user: { id: "u2", name: "Op", email: "op@x.test" },
    });

    const result = await setOrganizationMemberStatus(owner, "u2", "disabled");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.member.status).toBe("disabled");
    expect(memberUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: "disabled" },
      }),
    );
  });

  it("blocks disabling the sole active OWNER", async () => {
    memberFindUnique.mockResolvedValue({
      id: "om1",
      role: "OWNER",
      status: "active",
      user: { id: "u_other", name: "Other", email: "o@x.test" },
    });
    memberCount.mockResolvedValue(1);

    const result = await setOrganizationMemberStatus(
      owner,
      "u_other",
      "disabled",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(400);
    expect(memberUpdate).not.toHaveBeenCalled();
  });
});
