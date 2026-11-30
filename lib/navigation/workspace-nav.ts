export type WorkspaceNavGroupId =
  | "overview"
  | "catalogue"
  | "stock"
  | "sales"
  | "purchasing"
  | "administration";

export type WorkspaceNavItem = {
  href: string;
  label: string;
  group: WorkspaceNavGroupId;
  /** Hide from operators (e.g. store settings). */
  adminOnly?: boolean;
};

export type WorkspaceNavGroup = {
  id: WorkspaceNavGroupId;
  /** Null = render items without a section heading (Overview). */
  label: string | null;
  items: WorkspaceNavItem[];
};

const GROUP_ORDER: readonly {
  id: WorkspaceNavGroupId;
  label: string | null;
}[] = [
  { id: "overview", label: null },
  { id: "catalogue", label: "Catalogue" },
  { id: "stock", label: "Stock" },
  { id: "sales", label: "Sales" },
  { id: "purchasing", label: "Purchasing" },
  { id: "administration", label: "Administration" },
] as const;

export const WORKSPACE_NAV: WorkspaceNavItem[] = [
  { href: "/workspace/overview", label: "Overview", group: "overview" },
  { href: "/workspace/products", label: "Products", group: "catalogue" },
  { href: "/workspace/categories", label: "Categories", group: "catalogue" },
  { href: "/workspace/inventory", label: "Inventory", group: "stock" },
  { href: "/workspace/transfers", label: "Transfers", group: "stock" },
  { href: "/workspace/warehouses", label: "Warehouses", group: "stock" },
  { href: "/workspace/till", label: "Till", group: "sales" },
  { href: "/workspace/orders", label: "Orders", group: "sales" },
  { href: "/workspace/customers", label: "Customers", group: "sales" },
  { href: "/workspace/purchasing", label: "Purchasing", group: "purchasing" },
  { href: "/workspace/suppliers", label: "Suppliers", group: "purchasing" },
  { href: "/workspace/team", label: "Team", group: "administration" },
  { href: "/workspace/account", label: "Account", group: "administration" },
  {
    href: "/workspace/setup",
    label: "Setup Agent",
    group: "administration",
    adminOnly: true,
  },
  {
    href: "/workspace/billing",
    label: "Billing",
    group: "administration",
    adminOnly: true,
  },
  {
    href: "/workspace/settings",
    label: "Settings",
    group: "administration",
    adminOnly: true,
  },
];

/** Brand mark / home control — Inventory ops (matches `/workspace` index). */
export const WORKSPACE_BRAND_HOME = "/workspace/inventory";

export function workspaceNavForRole(canManageStore: boolean): WorkspaceNavItem[] {
  return WORKSPACE_NAV.filter((item) => !item.adminOnly || canManageStore);
}

/**
 * Grouped navigation for the workspace shell.
 * Empty groups are omitted (e.g. Administration with no visible items).
 */
export function workspaceNavGroupsForRole(
  canManageStore: boolean,
): WorkspaceNavGroup[] {
  const items = workspaceNavForRole(canManageStore);
  const byGroup = new Map<WorkspaceNavGroupId, WorkspaceNavItem[]>();

  for (const item of items) {
    const list = byGroup.get(item.group);
    if (list) list.push(item);
    else byGroup.set(item.group, [item]);
  }

  return GROUP_ORDER.flatMap(({ id, label }) => {
    const groupItems = byGroup.get(id);
    if (!groupItems?.length) return [];
    return [{ id, label, items: groupItems }];
  });
}

/**
 * Active when pathname equals the nav href or is a nested path under it.
 * Prefer longest matching href when multiple items could match (defensive).
 */
export function isWorkspaceNavActive(pathname: string, href: string): boolean {
  if (pathname === href || pathname.startsWith(`${href}/`)) {
    const longerMatch = WORKSPACE_NAV.some(
      (item) =>
        item.href !== href &&
        item.href.length > href.length &&
        (pathname === item.href || pathname.startsWith(`${item.href}/`)),
    );
    return !longerMatch;
  }
  return false;
}

export function resolveActiveWorkspaceHref(
  pathname: string,
  items: readonly WorkspaceNavItem[] = WORKSPACE_NAV,
): string | null {
  let best: string | null = null;
  for (const item of items) {
    if (pathname === item.href || pathname.startsWith(`${item.href}/`)) {
      if (!best || item.href.length > best.length) best = item.href;
    }
  }
  return best;
}
