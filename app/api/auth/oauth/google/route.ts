import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/get-session";
import { isDatabaseUnavailableError } from "@/server/db/errors";
import { safeInternalPath } from "@/lib/auth/safe-next-path";
import {
  getGoogleOAuthConfig,
  isGoogleOAuthConfigured,
} from "@/server/identity/oauth/config";
import { buildGoogleAuthorizationUrl } from "@/server/identity/oauth/google";
import {
  createOAuthState,
  type OAuthMode,
} from "@/server/identity/oauth/state";
import {
  clientIpFromRequest,
  gateAuthRateLimits,
} from "@/server/security/rate-limit";
import { OAUTH_START_IP } from "@/server/security/rate-limit/policies";

function redirectLogin(request: NextRequest, oauthCode: string) {
  const url = new URL("/login", request.nextUrl.origin);
  url.searchParams.set("oauth", oauthCode);
  return NextResponse.redirect(url);
}

/**
 * GET /api/auth/oauth/google
 * ?mode=login|link&next=/optional/internal/path
 *
 * Never surfaces a 500: unexpected failures (e.g. database down) send the user
 * back to /login with a message instead.
 */
export async function GET(request: NextRequest) {
  try {
    return await startGoogleOAuth(request);
  } catch (error) {
    const dbDown = isDatabaseUnavailableError(error);
    console.error("[oauth:google:start] unexpected_error", {
      name: error instanceof Error ? error.name : typeof error,
      dbDown,
    });
    return redirectLogin(request, dbDown ? "service_unavailable" : "failed");
  }
}

async function startGoogleOAuth(request: NextRequest) {
  const ip = clientIpFromRequest(request);
  const gate = await gateAuthRateLimits(request, "GET /api/auth/oauth/google", [
    { policy: OAUTH_START_IP, subject: ip },
  ]);
  if (!gate.ok) return gate.response;

  if (!isGoogleOAuthConfigured()) {
    return redirectLogin(request, "not_configured");
  }

  const config = getGoogleOAuthConfig();
  if (!config) {
    return redirectLogin(request, "not_configured");
  }

  const modeParam = request.nextUrl.searchParams.get("mode");
  const mode: OAuthMode = modeParam === "link" ? "link" : "login";
  const returnPath = safeInternalPath(request.nextUrl.searchParams.get("next"));

  let userId: string | null = null;
  if (mode === "link") {
    const session = await getSessionUser();
    if (!session) {
      return redirectLogin(request, "link_required_session");
    }
    userId = session.id;
  }

  const state = await createOAuthState({
    mode,
    userId,
    returnPath,
  });

  const authUrl = buildGoogleAuthorizationUrl({
    config,
    state: state.rawState,
    codeChallenge: state.codeChallenge,
    nonce: state.nonce,
  });

  return NextResponse.redirect(authUrl);
}
