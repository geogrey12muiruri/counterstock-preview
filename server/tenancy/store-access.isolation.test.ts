/**
 * Slice 2+3 tenant isolation — Organization → Store access.
 * Mocks Prisma; proves org membership + Store.organizationId gates.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  storeFindUnique,
  storeFindMany,
  orgMemberFindUnique,
  orgMemberFindMany,
  storeMemberFindUnique,
  storeMemberFindMany,
  userFindUnique,
} = vi.hoisted(() => ({
  storeFindUnique: vi.fn(),
  storeFindMany: vi.fn(),
  orgMemberFindUnique: vi.fn(),
  orgMemberFindMany: vi.fn(),
  storeMemberFindUnique: vi.fn(),
  storeMemberFindMany: vi.fn(),
  userFindUnique: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    store: {
      findUnique: storeFindUnique,
      findMany: storeFindMany,
    },
    organizationMember: {
      findUnique: orgMemberFindUnique,
      findMany: orgMemberFindMany,
    },
    storeMember: {
      findUnique: storeMemberFindUnique,
      findMany: storeMemberFindMany,
    },
    user: {
      findUnique: userFindUnique,
    },
  },
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: () => undefined,
    set: vi.fn(),
  })),
}));

import {
  assertStoreInOrganization,
  canInStore,
  listAccessibleStoreIds,
  requireStoreContext,
  resolveStoreAccess,
  resolveStoreContext,
} from "@/server/tenancy/store-access";
import {
  requirePlatformAdmin,
  resolveOrganizationContext,
} from "@/server/tenancy/organization-context";
import type { OrganizationContext } from "@/server/tenancy/organization-context";

const ORG_A = "org_a";
const ORG_B = "org_b";
const STORE_A1 = "store_a1";
const STORE_A2 = "store_a2";
const STORE_B1 = "store_b1";

const ownerA = { id: "user_owner_a", role: "admin" as const };
const adminA = { id: "user_admin_a", role: "user" as const };
const operatorA = { id: "user_op_a", role: "user" as const };
const ownerB = { id: "user_owner_b", role: "admin" as const };
const platformAdmin = {
  id: "user_platform",
  role: "admin" as const,
  platformRole: "PLATFORM_ADMIN",
};

function membership(
  userId: string,
  organizationId: string,
  role: "OWNER" | "ADMIN" | "OPERATOR",
  orgStatus: "active" | "suspended" = "active",
  memberStatus: "active" | "disabled" = "active",
) {
  return {
    id: `om_${userId}_${organizationId}`,
    userId,
    organizationId,
    role,
    status: memberStatus,
    organization: {
      id: organizationId,
      status: orgStatus,
      subscription: { plan: "business", status: "active" },
    },
  };
}

function mockStore(id: string, organizationId: string, name = id) {
  storeFindUnique.mockImplementation(async (args: { where: { id: string } }) => {
    if (args.where.id !== id) return null;
    return { id, name, organizationId };
  });
}

describe("assertStoreInOrganization", () => {
  it("requires matching organization ids", () => {
    expect(assertStoreInOrganization(ORG_A, ORG_A)).toBe(true);
    expect(assertStoreInOrganization(ORG_A, ORG_B)).toBe(false);
  });
});

describe("resolveStoreAccess — org membership model", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1. Owner A can access A1 and A2", async () => {
    for (const storeId of [STORE_A1, STORE_A2]) {
      storeFindUnique.mockResolvedValueOnce({
        id: storeId,
        organizationId: ORG_A,
      });
      orgMemberFindUnique.mockResolvedValueOnce(
        membership(ownerA.id, ORG_A, "OWNER"),
      );
      const access = await resolveStoreAccess(ownerA, storeId);
      expect(access).toMatchObject({
        storeId,
        organizationId: ORG_A,
        organizationRole: "OWNER",
        storeAccess: "org_wide",
      });
    }
  });

  it("2. Admin A can access A1 and A2", async () => {
    for (const storeId of [STORE_A1, STORE_A2]) {
      storeFindUnique.mockResolvedValueOnce({
        id: storeId,
        organizationId: ORG_A,
      });
      orgMemberFindUnique.mockResolvedValueOnce(
        membership(adminA.id, ORG_A, "ADMIN"),
      );
      const access = await resolveStoreAccess(adminA, storeId);
      expect(access?.storeAccess).toBe("org_wide");
      expect(access?.organizationRole).toBe("ADMIN");
    }
  });

  it("3. Operator A can access only assigned A stores", async () => {
    storeFindUnique.mockResolvedValue({
      id: STORE_A1,
      organizationId: ORG_A,
    });
    orgMemberFindUnique.mockResolvedValue(
      membership(operatorA.id, ORG_A, "OPERATOR"),
    );
    storeMemberFindUnique.mockResolvedValue({ id: "sm1" });
    expect(await resolveStoreAccess(operatorA, STORE_A1)).toMatchObject({
      storeAccess: "assigned",
      storeId: STORE_A1,
    });

    storeFindUnique.mockResolvedValue({
      id: STORE_A2,
      organizationId: ORG_A,
    });
    storeMemberFindUnique.mockResolvedValue(null);
    expect(await resolveStoreAccess(operatorA, STORE_A2)).toBeNull();
  });

  it("4–6. Org A users cannot access B1", async () => {
    for (const user of [ownerA, adminA, operatorA]) {
      storeFindUnique.mockResolvedValue({
        id: STORE_B1,
        organizationId: ORG_B,
      });
      orgMemberFindUnique.mockResolvedValue(null);
      expect(await resolveStoreAccess(user, STORE_B1)).toBeNull();
    }
  });

  it("7. Owner B cannot access A stores", async () => {
    storeFindUnique.mockResolvedValue({
      id: STORE_A1,
      organizationId: ORG_A,
    });
    orgMemberFindUnique.mockResolvedValue(null);
    expect(await resolveStoreAccess(ownerB, STORE_A1)).toBeNull();
  });

  it("8. Forged store cookie (B1) is rejected for Owner A", async () => {
    storeFindUnique.mockResolvedValue({
      id: STORE_B1,
      organizationId: ORG_B,
    });
    orgMemberFindUnique.mockResolvedValue(null);
    expect(await resolveStoreAccess(ownerA, STORE_B1)).toBeNull();
  });

  it("13. StoreMember alone cannot grant access without OrganizationMember", async () => {
    storeFindUnique.mockResolvedValue({
      id: STORE_A1,
      organizationId: ORG_A,
    });
    orgMemberFindUnique.mockResolvedValue(null);
    storeMemberFindUnique.mockResolvedValue({ id: "sm_orphan" });
    expect(await resolveStoreAccess(operatorA, STORE_A1)).toBeNull();
  });

  it("14. legacy User.role === admin does not grant cross-tenant store access", async () => {
    const legacyAdmin = { id: "legacy_admin", role: "admin" as const };
    storeFindUnique.mockResolvedValue({
      id: STORE_B1,
      organizationId: ORG_B,
    });
    orgMemberFindUnique.mockResolvedValue(null);
    expect(await resolveStoreAccess(legacyAdmin, STORE_B1)).toBeNull();

    orgMemberFindMany.mockResolvedValue([]);
    expect(await listAccessibleStoreIds(legacyAdmin)).toEqual([]);
  });

  it("16. platformRole is not an implicit customer store bypass", async () => {
    storeFindUnique.mockResolvedValue({
      id: STORE_A1,
      organizationId: ORG_A,
    });
    orgMemberFindUnique.mockResolvedValue(null);
    expect(await resolveStoreAccess(platformAdmin, STORE_A1)).toBeNull();

    orgMemberFindMany.mockResolvedValue([]);
    expect(await listAccessibleStoreIds(platformAdmin)).toEqual([]);
  });

  it("17. suspended organization fails closed for store access", async () => {
    storeFindUnique.mockResolvedValue({
      id: STORE_A1,
      organizationId: ORG_A,
    });
    orgMemberFindUnique.mockResolvedValue(
      membership(ownerA.id, ORG_A, "OWNER", "suspended"),
    );
    expect(await resolveStoreAccess(ownerA, STORE_A1)).toBeNull();
  });

  it("18. disabled / inactive membership fails closed", async () => {
    storeFindUnique.mockResolvedValue({
      id: STORE_A1,
      organizationId: ORG_A,
    });
    orgMemberFindUnique.mockResolvedValue(
      membership(ownerA.id, ORG_A, "OWNER", "active", "disabled"),
    );
    expect(await resolveStoreAccess(ownerA, STORE_A1)).toBeNull();
  });
});

describe("listAccessibleStoreIds — organization-scoped listing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("11. Owner A lists only A stores", async () => {
    orgMemberFindMany.mockResolvedValue([
      { organizationId: ORG_A, role: "OWNER" },
    ]);
    storeFindMany.mockResolvedValue([{ id: STORE_A1 }, { id: STORE_A2 }]);
    storeMemberFindMany.mockResolvedValue([]);

    const ids = await listAccessibleStoreIds(ownerA);
    expect(ids).toEqual([STORE_A1, STORE_A2]);
    expect(storeFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: { in: [ORG_A] } },
      }),
    );
  });

  it("Operator A lists only assigned stores in their org", async () => {
    orgMemberFindMany.mockResolvedValue([
      { organizationId: ORG_A, role: "OPERATOR" },
    ]);
    storeFindMany.mockResolvedValue([]);
    storeMemberFindMany.mockResolvedValue([{ storeId: STORE_A1 }]);

    expect(await listAccessibleStoreIds(operatorA)).toEqual([STORE_A1]);
    expect(storeMemberFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: operatorA.id,
          store: { organizationId: { in: [ORG_A] } },
        },
      }),
    );
  });
});

describe("organization context — cookie is a hint only", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("9. forged organization selection pointing to B is rejected", async () => {
    orgMemberFindMany.mockResolvedValue([
      membership(ownerA.id, ORG_A, "OWNER"),
    ]);
    const result = await resolveOrganizationContext(ownerA.id, ORG_B);
    expect(result).toEqual({ ok: false, error: { code: "FORBIDDEN_ORG" } });
  });

  it("resolves membership when hint matches", async () => {
    orgMemberFindMany.mockResolvedValue([
      membership(ownerA.id, ORG_A, "OWNER"),
    ]);
    const result = await resolveOrganizationContext(ownerA.id, ORG_A);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.context.organizationId).toBe(ORG_A);
      expect(result.context.organizationRole).toBe("OWNER");
    }
  });

  it("17. suspended org hint fails closed", async () => {
    orgMemberFindMany.mockResolvedValue([
      membership(ownerA.id, ORG_A, "OWNER", "suspended"),
    ]);
    const result = await resolveOrganizationContext(ownerA.id, ORG_A);
    expect(result).toEqual({ ok: false, error: { code: "ORG_SUSPENDED" } });
  });
});

describe("StoreContext + mutations across orgs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const orgContextA: OrganizationContext = {
    userId: ownerA.id,
    organizationId: ORG_A,
    membershipId: "om_a",
    organizationRole: "OWNER",
    organizationStatus: "active",
    entitlements: {
      plan: "business",
      maxStores: null,
      maxSeats: null,
      subscriptionStatus: "active",
    },
  };

  it("10. Store ID from another organization cannot build StoreContext", async () => {
    storeFindUnique.mockResolvedValue({
      id: STORE_B1,
      name: "B1",
      organizationId: ORG_B,
    });
    const ctx = await resolveStoreContext(orgContextA, STORE_B1);
    expect(ctx).toBeNull();

    const required = await requireStoreContext(orgContextA, STORE_B1);
    expect(required).toEqual({
      ok: false,
      error: { code: "FORBIDDEN_STORE" },
    });
  });

  it("builds StoreContext only when store.organizationId matches", async () => {
    storeFindUnique.mockResolvedValue({
      id: STORE_A1,
      name: "A1",
      organizationId: ORG_A,
    });
    orgMemberFindUnique.mockResolvedValue(
      membership(ownerA.id, ORG_A, "OWNER"),
    );
    const ctx = await resolveStoreContext(orgContextA, STORE_A1);
    expect(ctx).toMatchObject({
      storeId: STORE_A1,
      storeName: "A1",
      storeAccess: "org_wide",
      organization: orgContextA,
    });
  });

  it("12. canInStore rejects cross-org mutation attempts", async () => {
    storeFindUnique.mockResolvedValue({
      id: STORE_B1,
      organizationId: ORG_B,
    });
    orgMemberFindUnique.mockResolvedValue(null);
    expect(await canInStore(ownerA, "stock.write", STORE_B1)).toBe(false);
  });
});

describe("platform authorization is explicit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("15. PLATFORM_ADMIN passes requirePlatformAdmin", async () => {
    userFindUnique.mockResolvedValue({ platformRole: "PLATFORM_ADMIN" });
    expect(await requirePlatformAdmin(platformAdmin.id)).toBe(true);
  });

  it("customer without platformRole fails requirePlatformAdmin", async () => {
    userFindUnique.mockResolvedValue({ platformRole: null });
    expect(await requirePlatformAdmin(ownerA.id)).toBe(false);
  });
});
