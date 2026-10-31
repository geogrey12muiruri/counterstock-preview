import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import {
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/auth/session-token";
import { changePasswordBodySchema } from "@/lib/validations/auth";
import { changePasswordForUser } from "@/server/identity/auth-service";
import { issueSessionTokenForUser } from "@/server/identity/issue-session";

/**
 * Authenticated password change for the current session user only.
 * After bumping sessionVersion, re-issues a cookie with the new version
 * so this device stays signed in while all other JWTs are invalidated.
 */
export async function POST(request: NextRequest) {
  const session = await getSessionUser();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = changePasswordBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          "Check your current password and use a new password with at least 8 characters.",
      },
      { status: 400 },
    );
  }

  const result = await changePasswordForUser(session.id, parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  const token = await issueSessionTokenForUser(result.userId);
  if (!token) {
    const response = NextResponse.json({
      ok: true,
      message: "Password updated. Please sign in again.",
      redirectTo: "/login",
    });
    response.cookies.set(SESSION_COOKIE, "", {
      httpOnly: true,
      path: "/",
      maxAge: 0,
    });
    return response;
  }

  const response = NextResponse.json({
    ok: true,
    message: "Password updated. Other sessions have been signed out.",
  });
  const isSecure = request.nextUrl.protocol === "https:";
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(isSecure));
  return response;
}
