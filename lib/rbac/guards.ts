/**
 * API / SSR authorization guards.
 * UI must mirror these — never replace them as the security boundary.
 *
 * Slice 5: prefer requireSession + canInStore / organization helpers.
 * requirePermission still keys off legacy User.role — do not use for tenant ops.
 */

import { NextResponse } from "next/server";
import {
  forbiddenResponse,
  unauthorizedResponse,
} from "@/lib/api/http-responses";
import { can, type PolicyUser } from "./policy";
import type { Permission } from "./permissions";
import { requirePlatformAdmin } from "@/server/tenancy/organization-context";

export type RequireSessionResult =
  | { ok: true; user: PolicyUser }
  | { ok: false; response: NextResponse };

/** 401 if no session. */
export function requireSession(
  session: PolicyUser | null | undefined,
): RequireSessionResult {
  if (!session?.id) {
    return { ok: false, response: unauthorizedResponse() };
  }
  return { ok: true, user: session };
}

export type RequirePermissionResult =
  | { ok: true; user: PolicyUser }
  | { ok: false; response: NextResponse };

/**
 * @deprecated Slice 5 — uses legacy User.role via `can()`.
 * For tenant operations use requireSession + canInStore.
 * For platform tools use requirePlatformAdminGate.
 */
export function requirePermission(
  session: PolicyUser | null | undefined,
  permission: Permission,
): RequirePermissionResult {
  const auth = requireSession(session);
  if (!auth.ok) return auth;
  if (!can(auth.user, permission)) {
    return { ok: false, response: forbiddenResponse() };
  }
  return { ok: true, user: auth.user };
}

/** 401 / 403 for PLATFORM_ADMIN-only routes (not organization roles). */
export async function requirePlatformAdminGate(
  session: PolicyUser | null | undefined,
): Promise<RequireSessionResult> {
  const auth = requireSession(session);
  if (!auth.ok) return auth;
  if (!(await requirePlatformAdmin(auth.user.id))) {
    return { ok: false, response: forbiddenResponse() };
  }
  return auth;
}
