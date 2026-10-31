/**
 * Slice 5 — organization permissions are authoritative; User.role is not.
 */
import { describe, expect, it } from "vitest";
import {
  organizationRoleCan,
  permissionsForOrganizationRole,
  isPlatformPermission,
  PLATFORM_PERMISSIONS,
} from "@/lib/tenancy/organization-permissions";
import { ORGANIZATION_MEMBER_ROLES } from "@/lib/tenancy/organization-roles";

describe("permissionsForOrganizationRole", () => {
  it("OWNER and ADMIN share tenant ops permissions", () => {
    const owner = permissionsForOrganizationRole("OWNER");
    const admin = permissionsForOrganizationRole("ADMIN");
    expect(owner).toEqual(admin);
    expect(owner).toContain("stores.manage");
    expect(owner).toContain("catalog.write");
    expect(owner).toContain("stock.write");
  });

  it("OPERATOR cannot manage stores or write catalogue", () => {
    const ops = permissionsForOrganizationRole("OPERATOR");
    expect(ops).not.toContain("stores.manage");
    expect(ops).not.toContain("catalog.write");
    expect(ops).toContain("stock.write");
    expect(ops).toContain("orders.write");
    expect(ops).toContain("pos.checkout");
  });

  it("organization roles never receive platform permissions", () => {
    for (const role of ORGANIZATION_MEMBER_ROLES) {
      for (const p of PLATFORM_PERMISSIONS) {
        expect(organizationRoleCan(role, p)).toBe(false);
        expect(isPlatformPermission(p)).toBe(true);
      }
    }
  });
});
