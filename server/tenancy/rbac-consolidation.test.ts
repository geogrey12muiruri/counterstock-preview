/**
 * Slice 5 — canInStore ignores User.role; OrganizationMember is authoritative.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  storeFindUnique,
  orgMemberFindUnique,
  storeMemberFindUnique,
} = vi.hoisted(() => ({
  storeFindUnique: vi.fn(),
  orgMemberFindUnique: vi.fn(),
  storeMemberFindUnique: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    store: { findUnique: storeFindUnique },
    organizationMember: { findUnique: orgMemberFindUnique },
    storeMember: { findUnique: storeMemberFindUnique },
  },
}));

import { canInStore } from "@/server/tenancy/store-access";

describe("canInStore ignores User.role", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storeFindUnique.mockResolvedValue({
      id: "st1",
      organizationId: "org1",
    });
  });

  it("User.role admin without OrganizationMember is denied", async () => {
    orgMemberFindUnique.mockResolvedValue(null);
    await expect(
      canInStore({ id: "u1", role: "admin" }, "catalog.write", "st1"),
    ).resolves.toBe(false);
  });

  it("Organization OWNER with User.role=user can manage stores", async () => {
    orgMemberFindUnique.mockResolvedValue({
      role: "OWNER",
      status: "active",
      organization: { status: "active" },
    });
    await expect(
      canInStore({ id: "u1", role: "user" }, "stores.manage", "st1"),
    ).resolves.toBe(true);
  });

  it("Organization OPERATOR with User.role=admin still cannot write catalogue", async () => {
    orgMemberFindUnique.mockResolvedValue({
      role: "OPERATOR",
      status: "active",
      organization: { status: "active" },
    });
    storeMemberFindUnique.mockResolvedValue({ id: "sm1" });
    await expect(
      canInStore({ id: "u1", role: "admin" }, "catalog.write", "st1"),
    ).resolves.toBe(false);
    await expect(
      canInStore({ id: "u1", role: "admin" }, "stock.write", "st1"),
    ).resolves.toBe(true);
  });

  it("platform permissions are never granted via canInStore", async () => {
    orgMemberFindUnique.mockResolvedValue({
      role: "OWNER",
      status: "active",
      organization: { status: "active" },
    });
    await expect(
      canInStore({ id: "u1", role: "admin" }, "admin.portal", "st1"),
    ).resolves.toBe(false);
    await expect(
      canInStore({ id: "u1", role: "admin" }, "users.manage", "st1"),
    ).resolves.toBe(false);
  });
});
