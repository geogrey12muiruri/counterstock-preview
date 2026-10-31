import { describe, expect, it } from "vitest";
import {
  isPlatformAdmin,
  orgRoleCanCreateStore,
  orgRoleCanManageBilling,
  orgRoleCanManageTeam,
  orgRoleCanWriteCatalogue,
  orgRoleHasAllStoresAccess,
  PLATFORM_ADMIN,
} from "@/lib/tenancy/organization-roles";

describe("organization roles (Phase 1 foundation)", () => {
  it("never treats null platformRole as platform admin", () => {
    expect(isPlatformAdmin(null)).toBe(false);
    expect(isPlatformAdmin(undefined)).toBe(false);
    expect(isPlatformAdmin(PLATFORM_ADMIN)).toBe(true);
  });

  it("grants OWNER/ADMIN all-store and catalogue write; OPERATOR neither", () => {
    expect(orgRoleHasAllStoresAccess("OWNER")).toBe(true);
    expect(orgRoleHasAllStoresAccess("ADMIN")).toBe(true);
    expect(orgRoleHasAllStoresAccess("OPERATOR")).toBe(false);

    expect(orgRoleCanWriteCatalogue("OWNER")).toBe(true);
    expect(orgRoleCanWriteCatalogue("ADMIN")).toBe(true);
    expect(orgRoleCanWriteCatalogue("OPERATOR")).toBe(false);
  });

  it("restricts billing to OWNER", () => {
    expect(orgRoleCanManageBilling("OWNER")).toBe(true);
    expect(orgRoleCanManageBilling("ADMIN")).toBe(false);
    expect(orgRoleCanManageBilling("OPERATOR")).toBe(false);
  });

  it("allows OWNER/ADMIN to manage team and create stores", () => {
    expect(orgRoleCanManageTeam("ADMIN")).toBe(true);
    expect(orgRoleCanCreateStore("OWNER")).toBe(true);
    expect(orgRoleCanCreateStore("OPERATOR")).toBe(false);
  });
});
