import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import {
  listAccessibleStores,
  setCurrentStoreCookie,
} from "@/lib/auth/post-login-path";
import {
  createStoreBodySchema,
  createStoreForOrganization,
} from "@/server/tenancy/store-service";
import { setCurrentOrganizationCookie } from "@/server/tenancy/organization-context";

export async function GET() {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const stores = await listAccessibleStores(gate.user);
  return NextResponse.json({ stores });
}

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

  const parsed = createStoreBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide a valid store name." },
      { status: 400 },
    );
  }

  const result = await createStoreForOrganization(gate.user, parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  await setCurrentOrganizationCookie(result.store.organizationId);
  await setCurrentStoreCookie(result.store.id);
  return NextResponse.json({ store: result.store }, { status: 201 });
}
