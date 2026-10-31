import { NextRequest, NextResponse } from "next/server";
import { resolvePostLoginPath } from "@/lib/auth/post-login-path";
import { verifyEmailWithToken } from "@/server/identity/auth-service";
import { issueSessionTokenForUser } from "@/server/identity/issue-session";
import {
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/auth/session-token";
import {
  CURRENT_ORGANIZATION_COOKIE,
  CURRENT_ORGANIZATION_MAX_AGE_SECONDS,
} from "@/lib/stores/organization-cookie";
import {
  clientIpFromRequest,
  gateAuthRateLimits,
} from "@/server/security/rate-limit";
import { VERIFY_IP } from "@/server/security/rate-limit/policies";

/**
 * GET /api/auth/verify-email?token=...
 * Consumes token, activates user/org, sets session, redirects into onboarding.
 */
export async function GET(request: NextRequest) {
  const ip = clientIpFromRequest(request);
  const gate = await gateAuthRateLimits(
    request,
    "GET /api/auth/verify-email",
    [{ policy: VERIFY_IP, subject: ip }],
  );
  if (!gate.ok) {
    // Browser email links: redirect with a generic message (still throttled).
    if (gate.response.status === 429 || gate.response.status === 503) {
      const failed = new URL("/verify-email", request.nextUrl.origin);
      failed.searchParams.set(
        "error",
        "Too many attempts. Please try again later.",
      );
      const redirect = NextResponse.redirect(failed);
      const retryAfter = gate.response.headers.get("Retry-After");
      if (retryAfter) redirect.headers.set("Retry-After", retryAfter);
      return redirect;
    }
    return gate.response;
  }

  const rawToken = request.nextUrl.searchParams.get("token") ?? "";
  const result = await verifyEmailWithToken(rawToken);

  if (!result.ok) {
    const failed = new URL("/verify-email", request.nextUrl.origin);
    failed.searchParams.set("error", result.error);
    return NextResponse.redirect(failed);
  }

  const token = await issueSessionTokenForUser(result.user.id);
  if (!token) {
    const failed = new URL("/verify-email", request.nextUrl.origin);
    failed.searchParams.set(
      "error",
      "Account verified, but session could not be created. Please sign in.",
    );
    return NextResponse.redirect(failed);
  }

  const redirectTo = await resolvePostLoginPath(result.user);
  const isSecure = request.nextUrl.protocol === "https:";
  const response = NextResponse.redirect(
    new URL(redirectTo, request.nextUrl.origin),
  );
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(isSecure));
  if (result.organizationId) {
    response.cookies.set(CURRENT_ORGANIZATION_COOKIE, result.organizationId, {
      httpOnly: true,
      secure: isSecure,
      sameSite: "lax",
      path: "/",
      maxAge: CURRENT_ORGANIZATION_MAX_AGE_SECONDS,
    });
  }
  return response;
}
