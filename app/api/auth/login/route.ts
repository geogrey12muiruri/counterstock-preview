import { NextRequest, NextResponse } from "next/server";
import { resolvePostLoginPath } from "@/lib/auth/post-login-path";
import { loginBodySchema } from "@/lib/validations/auth";
import { authenticateUser } from "@/server/identity/auth-service";
import { issueSessionTokenForUser } from "@/server/identity/issue-session";
import {
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/auth/session-token";
import {
  clientIpFromRequest,
  gateAuthRateLimits,
  normalizeEmailForRateLimit,
} from "@/server/security/rate-limit";
import { LOGIN_EMAIL, LOGIN_IP } from "@/server/security/rate-limit/policies";

export async function POST(request: NextRequest) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = loginBodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid email or password." },
      { status: 400 },
    );
  }

  const ip = clientIpFromRequest(request);
  const email = normalizeEmailForRateLimit(parsed.data.email);
  const gate = await gateAuthRateLimits(request, "POST /api/auth/login", [
    { policy: LOGIN_IP, subject: ip },
    { policy: LOGIN_EMAIL, subject: email },
  ]);
  if (!gate.ok) return gate.response;

  const result = await authenticateUser(parsed.data);
  if (!result.ok) {
    if (result.status === 403 && result.code === "EMAIL_VERIFICATION_REQUIRED") {
      return NextResponse.json(
        {
          error: result.error,
          code: result.code,
          email: result.email,
          redirectTo: `/verify-email/pending?email=${encodeURIComponent(result.email)}`,
        },
        { status: 403 },
      );
    }
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  const token = await issueSessionTokenForUser(result.user.id);
  if (!token) {
    return NextResponse.json(
      { error: "Could not create session." },
      { status: 500 },
    );
  }

  const redirectTo = await resolvePostLoginPath(result.user);
  const response = NextResponse.json({
    user: result.user,
    redirectTo,
  });
  const isSecure = request.nextUrl.protocol === "https:";
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(isSecure));
  return response;
}
