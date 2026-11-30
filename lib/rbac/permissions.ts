/**
 * Coarse permission identifiers — prefer these over dozens of micro-actions.
 * UI may hide actions; API/SSR must enforce with `can` / `requirePermission`.
 */

export const PERMISSIONS = [
  // Platform (admin)
  "users.manage",
  "system-config.manage",
  "audit.read",
  "admin.portal",
  // Tenancy
  "stores.manage",
  "stores.switch",
  // Domain
  "catalog.read",
  "catalog.write",
  "services.read",
  "services.write",
  "stock.read",
  "stock.write",
  "orders.read",
  "orders.write",
  "pos.checkout",
  "pricing.read",
  "pricing.write",
  "purchasing.read",
  "purchasing.write",
  "invoices.read",
  "invoices.write",
  "invoices.pay",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}

/** Human-readable labels for admin UI / docs. */
export const PERMISSION_LABELS: Record<Permission, string> = {
  "users.manage": "Manage users & roles",
  "system-config.manage": "Manage system configuration",
  "audit.read": "Read audit logs",
  "admin.portal": "Access admin portal",
  "stores.manage": "Create & manage stores / members",
  "stores.switch": "Switch active store context",
  "catalog.read": "View catalog",
  "catalog.write": "Create & edit catalog",
  "services.read": "View services",
  "services.write": "Create & edit services",
  "stock.read": "View stock & warehouses",
  "stock.write": "Allocate, transfer, adjust stock",
  "orders.read": "View orders",
  "orders.write": "Create & update orders",
  "pos.checkout": "Complete POS till checkout",
  "pricing.read": "View store selling prices",
  "pricing.write": "Set & clear store selling prices",
  "purchasing.read": "View suppliers & purchase orders",
  "purchasing.write": "Manage suppliers & purchase orders",
  "invoices.read": "View invoices",
  "invoices.write": "Create & edit invoices",
  "invoices.pay": "Pay invoices",
};
