import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import { setCurrentStoreCookie } from "@/lib/auth/post-login-path";
import { resolveStoreAccess } from "@/server/tenancy/store-access";
import { setCurrentOrganizationCookie } from "@/server/tenancy/organization-context";

const bodySchema = z.object({
  storeId: z.string().min(1),
});

/** POST /api/stores/current — set active store cookie after org/store access check. */
export async function POST(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "storeId is required." }, { status: 400 });
  }

  const access = await resolveStoreAccess(gate.user, parsed.data.storeId);
  if (!access) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await setCurrentOrganizationCookie(access.organizationId);
  await setCurrentStoreCookie(parsed.data.storeId);
  return NextResponse.json({ ok: true, storeId: parsed.data.storeId });
}
