/**
 * Canonical catalogue tenant resolver (Plan §4.2).
 *
 * The organization is derived from the store row, never from the organization
 * cookie. This module must not import `next/headers` or read cookies.
 */

import type { PolicyUser } from "@/lib/rbac";
import { organizationRoleCan } from "@/lib/tenancy/organization-permissions";
import { orgRoleCanWriteCatalogue } from "@/lib/tenancy/organization-roles";
import {
  resolveOrganizationContext,
  type OrganizationContext,
} from "@/server/tenancy/organization-context";
import { resolveStoreAccess } from "@/server/tenancy/store-access";
import {
  catalogueFail,
  type CatalogueFailure,
} from "@/server/catalogue/catalogue-errors";

export type CatalogueNeed = "catalog.read" | "catalog.write";

export type CatalogueContext = {
  ok: true;
  context: OrganizationContext;
  organizationId: string;
  storeId: string | null;
  canWrite: boolean;
};

export type CatalogueContextResult = CatalogueContext | CatalogueFailure;

export async function resolveCatalogueContext(
  actor: PolicyUser | null | undefined,
  opts: {
    storeId: string | null | undefined;
    /** Only for flows that run before a store exists, or that send an org explicitly. */
    explicitOrganizationId?: string | null;
    need: CatalogueNeed;
  },
): Promise<CatalogueContextResult> {
  if (!actor?.id) {
    return catalogueFail(401, "UNAUTHENTICATED", "Unauthorized");
  }

  let organizationId: string;
  if (opts.storeId) {
    const access = await resolveStoreAccess(actor, opts.storeId);
    if (!access) {
      return catalogueFail(404, "STORE_NOT_FOUND", "Store not found.");
    }
    organizationId = access.organizationId;
    if (
      opts.explicitOrganizationId &&
      opts.explicitOrganizationId !== organizationId
    ) {
      return catalogueFail(
        409,
        "ORGANIZATION_MISMATCH",
        "This location belongs to a different business.",
      );
    }
  } else if (opts.explicitOrganizationId) {
    organizationId = opts.explicitOrganizationId;
  } else {
    return catalogueFail(400, "STORE_REQUIRED", "A store is required.");
  }

  const resolved = await resolveOrganizationContext(actor.id, organizationId);
  if (!resolved.ok || resolved.context.organizationId !== organizationId) {
    return catalogueFail(403, "FORBIDDEN", "Forbidden");
  }
  const context = resolved.context;
  const role = context.organizationRole;
  const canWrite = orgRoleCanWriteCatalogue(role);

  const allowed =
    opts.need === "catalog.write"
      ? canWrite
      : organizationRoleCan(role, "catalog.read");
  if (!allowed) {
    return catalogueFail(403, "FORBIDDEN", "Forbidden");
  }

  return {
    ok: true,
    context,
    organizationId,
    storeId: opts.storeId ?? null,
    canWrite,
  };
}
