import { describe, expect, it } from "vitest";
import {
  isWorkspaceNavActive,
  resolveActiveWorkspaceHref,
  WORKSPACE_BRAND_HOME,
  WORKSPACE_NAV,
  workspaceNavForRole,
  workspaceNavGroupsForRole,
} from "@/lib/navigation/workspace-nav";

describe("WORKSPACE_NAV", () => {
  it("keeps existing routes without inventing destinations", () => {
    const hrefs = WORKSPACE_NAV.map((item) => item.href);
    expect(hrefs).toEqual([
      "/workspace/overview",
      "/workspace/products",
      "/workspace/categories",
      "/workspace/inventory",
      "/workspace/transfers",
      "/workspace/warehouses",
      "/workspace/till",
      "/workspace/orders",
      "/workspace/customers",
      "/workspace/purchasing",
      "/workspace/suppliers",
      "/workspace/team",
      "/workspace/account",
      "/workspace/setup",
      "/workspace/billing",
      "/workspace/settings",
    ]);
  });

  it("points the brand home at Inventory (matches workspace landing)", () => {
    expect(WORKSPACE_BRAND_HOME).toBe("/workspace/inventory");
  });

  it("orders Stock as Inventory → Transfers → Warehouses", () => {
    const stock = WORKSPACE_NAV.filter((item) => item.group === "stock").map(
      (item) => item.label,
    );
    expect(stock).toEqual(["Inventory", "Transfers", "Warehouses"]);
  });
});

describe("workspaceNavForRole", () => {
  it("hides Settings from non-managers", () => {
    const labels = workspaceNavForRole(false).map((item) => item.label);
    expect(labels).not.toContain("Settings");
    expect(labels).toContain("Team");
  });

  it("includes Settings, Billing and Setup Agent for store managers", () => {
    const labels = workspaceNavForRole(true).map((item) => item.label);
    expect(labels).toContain("Settings");
    expect(labels).toContain("Billing");
    expect(labels).toContain("Setup Agent");
  });
});

describe("workspaceNavGroupsForRole", () => {
  it("groups destinations in the design-system order", () => {
    const groups = workspaceNavGroupsForRole(true);
    expect(groups.map((g) => g.id)).toEqual([
      "overview",
      "catalogue",
      "stock",
      "sales",
      "purchasing",
      "administration",
    ]);
    expect(groups.find((g) => g.id === "catalogue")?.label).toBe("Catalogue");
    expect(groups.find((g) => g.id === "overview")?.label).toBeNull();
    expect(
      groups.find((g) => g.id === "stock")?.items.map((i) => i.label),
    ).toEqual(["Inventory", "Transfers", "Warehouses"]);
  });

  it("omits Settings and Billing from Administration for operators", () => {
    const admin = workspaceNavGroupsForRole(false).find(
      (g) => g.id === "administration",
    );
    expect(admin?.items.map((i) => i.label)).toEqual(["Team", "Account"]);
  });
});

describe("isWorkspaceNavActive", () => {
  it("marks nested product and transfer routes active under their parents", () => {
    expect(isWorkspaceNavActive("/workspace/products", "/workspace/products")).toBe(
      true,
    );
    expect(
      isWorkspaceNavActive("/workspace/products/sku_1", "/workspace/products"),
    ).toBe(true);
    expect(
      isWorkspaceNavActive("/workspace/transfers/tr_1", "/workspace/transfers"),
    ).toBe(true);
    expect(
      isWorkspaceNavActive("/workspace/orders/ord_1", "/workspace/orders"),
    ).toBe(true);
    expect(
      isWorkspaceNavActive("/workspace/purchasing/po_1", "/workspace/purchasing"),
    ).toBe(true);
  });

  it("does not mark sibling routes active", () => {
    expect(
      isWorkspaceNavActive("/workspace/products", "/workspace/categories"),
    ).toBe(false);
    expect(
      isWorkspaceNavActive("/workspace/inventory", "/workspace/transfers"),
    ).toBe(false);
  });
});

describe("resolveActiveWorkspaceHref", () => {
  it("resolves the longest matching nav href", () => {
    expect(resolveActiveWorkspaceHref("/workspace/overview")).toBe(
      "/workspace/overview",
    );
    expect(resolveActiveWorkspaceHref("/workspace/products/abc")).toBe(
      "/workspace/products",
    );
    expect(resolveActiveWorkspaceHref("/login")).toBeNull();
  });
});
