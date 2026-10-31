import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { SESSION_COOKIE } from "@/lib/auth/session-token";
import { bumpSessionVersion } from "@/server/identity/session-version";

/**
 * Logout all devices/sessions for the current user.
 * Bumps sessionVersion (invalidates JWTs) and clears this browser's cookie.
 * No dedicated UI in Slice 2 — API surface for account-security actions.
 */
export async function POST() {
  const session = await getSessionUser();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  await bumpSessionVersion(session.id);

  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    path: "/",
    maxAge: 0,
  });
  return response;
}
