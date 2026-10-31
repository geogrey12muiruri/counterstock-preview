import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { requireSession } from "@/lib/rbac";
import {
  listMappingProfiles,
  saveMappingProfileSchema,
  upsertMappingProfile,
} from "@/server/catalogue/mapping-profile-service";
import {
  catalogueBadRequest,
  catalogueErrorResponse,
  readJsonBody,
} from "@/server/catalogue/catalogue-http";

/** GET /api/catalogue/import-profiles?storeId= */
export async function GET(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const storeId = request.nextUrl.searchParams.get("storeId");
  if (!storeId) {
    return catalogueBadRequest("storeId is required.", "STORE_REQUIRED");
  }

  const result = await listMappingProfiles(gate.user, storeId);
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ profiles: result.profiles });
}

/** POST /api/catalogue/import-profiles — create or update by storeId+name. */
export async function POST(request: NextRequest) {
  const session = await getSessionUser();
  const gate = requireSession(session);
  if (!gate.ok) return gate.response;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = saveMappingProfileSchema.safeParse(body.json);
  if (!parsed.success) {
    return catalogueBadRequest("Provide storeId, name, and mapping.");
  }

  const result = await upsertMappingProfile(gate.user, parsed.data);
  if (!result.ok) return catalogueErrorResponse(result);
  return NextResponse.json({ profile: result.profile });
}
