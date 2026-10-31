import { describe, expect, it } from "vitest";
import {
  ACTIVE_ROLES,
  ASSIGNABLE_ROLES,
  DEFAULT_PUBLIC_SIGNUP_ROLE,
  can,
  canAccessAsBuyer,
  canAccessStoreOwnedRecord,
  effectiveRole,
  isAdminRole,
  normalizeRole,
  permissionsForRole,
  requirePermission,
  requireSession,
  PERMISSIONS,
} from "@/lib/rbac";
import { canInStoreWithMemberships } from "@/server/tenancy/store-access";

describe("roles", () => {
  it("defaults public signup to user until org self-serve is enabled", () => {
    expect(DEFAULT_PUBLIC_SIGNUP_ROLE).toBe("user");
  });

  it("lists assignable staff roles only (no client/supplier logins yet)", () => {
    expect(ACTIVE_ROLES).toEqual(["admin", "user", "client", "supplier"]);
    expect(ASSIGNABLE_ROLES).toEqual(["admin", "user"]);
  });
  it("normalizes null/unknown to user (never admin)", () => {
    expect(normalizeRole(null)).toBe("user");
    expect(normalizeRole("")).toBe("user");
    expect(normalizeRole("weird")).toBe("user");
    expect(normalizeRole("admin")).toBe("admin");
    expect(effectiveRole("client")).toBe("client");
    expect(isAdminRole("admin")).toBe(true);
    expect(isAdminRole("user")).toBe(false);
  });
});

describe("permission matrix can()", () => {
  const admin = { id: "a1", role: "admin" };
  const operator = { id: "u1", role: "user" };
  const client = { id: "c1", role: "client" };
  const supplier = { id: "s1", role: "supplier" };

  it("admin has every permission", () => {
    for (const p of PERMISSIONS) {
      expect(can(admin, p)).toBe(true);
    }
  });

  it("operator has store ops but not platform admin", () => {
    expect(can(operator, "catalog.write")).toBe(true);
    expect(can(operator, "stock.write")).toBe(true);
    expect(can(operator, "orders.write")).toBe(true);
    expect(can(operator, "pos.checkout")).toBe(true);
    expect(can(operator, "pricing.read")).toBe(true);
    expect(can(operator, "pricing.write")).toBe(true);
    expect(can(operator, "purchasing.read")).toBe(true);
    expect(can(operator, "purchasing.write")).toBe(true);
    expect(can(operator, "invoices.write")).toBe(true);
    expect(can(operator, "stores.switch")).toBe(true);
    expect(can(operator, "stores.manage")).toBe(false);
    expect(can(operator, "users.manage")).toBe(false);
    expect(can(operator, "system-config.manage")).toBe(false);
    expect(can(operator, "audit.read")).toBe(false);
    expect(can(operator, "admin.portal")).toBe(false);
  });

  it("client can browse, order, pay — not write catalog/stock/invoices/pricing", () => {
    expect(can(client, "catalog.read")).toBe(true);
    expect(can(client, "orders.write")).toBe(true);
    expect(can(client, "invoices.pay")).toBe(true);
    expect(can(client, "invoices.write")).toBe(false);
    expect(can(client, "catalog.write")).toBe(false);
    expect(can(client, "stock.write")).toBe(false);
    expect(can(client, "pricing.read")).toBe(false);
    expect(can(client, "pricing.write")).toBe(false);
    expect(can(client, "purchasing.read")).toBe(false);
    expect(can(client, "purchasing.write")).toBe(false);
    expect(can(client, "users.manage")).toBe(false);
  });

  it("supplier is read-scoped", () => {
    expect(can(supplier, "catalog.read")).toBe(true);
    expect(can(supplier, "stock.read")).toBe(true);
    expect(can(supplier, "orders.read")).toBe(true);
    expect(can(supplier, "invoices.read")).toBe(true);
    expect(can(supplier, "pricing.read")).toBe(false);
    expect(can(supplier, "pricing.write")).toBe(false);
    expect(can(supplier, "purchasing.read")).toBe(false);
    expect(can(supplier, "purchasing.write")).toBe(false);
    expect(can(supplier, "catalog.write")).toBe(false);
    expect(can(supplier, "orders.write")).toBe(false);
  });

  it("unauthenticated cannot", () => {
    expect(can(null, "catalog.read")).toBe(false);
    expect(can({ id: "", role: "admin" }, "users.manage")).toBe(false);
  });
});

describe("ownership helpers", () => {
  it("admin accesses any owned record; operator only own", () => {
    expect(
      canAccessStoreOwnedRecord({ id: "a1", role: "admin" }, "other"),
    ).toBe(true);
    expect(
      canAccessStoreOwnedRecord({ id: "u1", role: "user" }, "u1"),
    ).toBe(true);
    expect(
      canAccessStoreOwnedRecord({ id: "u1", role: "user" }, "other"),
    ).toBe(false);
  });

  it("client buyer scope", () => {
    expect(canAccessAsBuyer({ id: "c1", role: "client" }, "c1")).toBe(true);
    expect(canAccessAsBuyer({ id: "c1", role: "client" }, "other")).toBe(
      false,
    );
    expect(canAccessAsBuyer({ id: "u1", role: "user" }, "u1")).toBe(false);
  });
});

describe("guards", () => {
  it("requireSession 401 without user", () => {
    const r = requireSession(null);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.response.status).toBe(401);
  });

  it("requirePermission 403 when missing permission", () => {
    const r = requirePermission({ id: "u1", role: "user" }, "users.manage");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.response.status).toBe(403);
  });

  it("requirePermission ok when allowed", () => {
    const r = requirePermission({ id: "a1", role: "admin" }, "users.manage");
    expect(r.ok).toBe(true);
  });
});

describe("canInStoreWithMemberships", () => {
  const memberships = [
    { storeId: "st1", memberRole: "operator" as const },
  ];

  it("does not grant access from User.role admin alone (membership list only)", () => {
    expect(
      canInStoreWithMemberships(
        { id: "a1", role: "admin" },
        "catalog.write",
        "st-other",
        memberships,
      ),
    ).toBe(false);
  });

  it("membership on that store is required (User.role ignored)", () => {
    expect(
      canInStoreWithMemberships(
        { id: "u1", role: "user" },
        "catalog.write",
        "st1",
        memberships,
      ),
    ).toBe(true);
    expect(
      canInStoreWithMemberships(
        { id: "u1", role: "user" },
        "catalog.write",
        "st2",
        memberships,
      ),
    ).toBe(false);
  });
});

describe("permissionsForRole completeness", () => {
  it("every role returns a non-empty list contained in PERMISSIONS", () => {
    for (const role of ACTIVE_ROLES) {
      const list = permissionsForRole(role);
      expect(list.length).toBeGreaterThan(0);
      for (const p of list) {
        expect(PERMISSIONS).toContain(p);
      }
    }
  });
});
