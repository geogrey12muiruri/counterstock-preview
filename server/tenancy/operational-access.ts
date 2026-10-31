/**
 * Operational resource access helpers.
 * Prefer Store inheritance (Store → Warehouse/Customer/…) over denormalized organizationId.
 * Cross-tenant denials use 404 semantics (fail closed, no existence leak).
 */

import type { PolicyUser, Permission } from "@/lib/rbac";
import { canInStore } from "@/server/tenancy/store-access";

/**
 * True when the actor may act in the store under the given permission.
 */
export async function actorCanAccessStore(
  actor: PolicyUser,
  permission: Permission,
  storeId: string,
): Promise<boolean> {
  return canInStore(actor, permission, storeId);
}

/**
 * After loading a store-owned row by id, gate access without leaking existence.
 * Returns a 404 result shape when the actor cannot access the row's store.
 */
export function notFoundResult(message: string): {
  ok: false;
  status: 404;
  error: string;
} {
  return { ok: false, status: 404, error: message };
}

export async function denyIfCannotAccessStore(
  actor: PolicyUser,
  permission: Permission,
  storeId: string,
  notFoundMessage: string,
): Promise<{ ok: true } | { ok: false; status: 404; error: string }> {
  if (!(await canInStore(actor, permission, storeId))) {
    return notFoundResult(notFoundMessage);
  }
  return { ok: true };
}
