import { NextRequest, NextResponse } from "next/server";
import { resolvePostLoginPath } from "@/lib/auth/post-login-path";
import { SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session-token";
import { getSessionUser } from "@/lib/auth/get-session";
import { isDatabaseUnavailableError } from "@/server/db/errors";
import {
  getGoogleOAuthConfig,
  isGoogleOAuthConfigured,
} from "@/server/identity/oauth/config";
import {
  exchangeGoogleAuthorizationCode,
  verifyGoogleIdToken,
} from "@/server/identity/oauth/google";
import { resolveGoogleOAuthLogin } from "@/server/identity/oauth/resolve-identity";
import { consumeOAuthState } from "@/server/identity/oauth/state";
import { issueSessionTokenForUser } from "@/server/identity/issue-session";
import {
  clientIpFromRequest,
  gateAuthRateLimits,
} from "@/server/security/rate-limit";
import { OAUTH_CALLBACK_IP } from "@/server/security/rate-limit/policies";

function oauthDebug(step: string, detail?: Record<string, unknown>) {
  // Always log step names in production — no tokens/secrets in detail.
  const extra = detail ? ` ${JSON.stringify(detail)}` : "";
  console.error(`[oauth:google:callback] ${step}${extra}`);
}

function redirectWithOAuth(
  request: NextRequest,
  path: string,
  oauthCode: string,
) {
  const url = new URL(path, request.nextUrl.origin);
  if (!url.searchParams.has("oauth")) {
    url.searchParams.set("oauth", oauthCode);
  }
  return NextResponse.redirect(url);
}

/**
 * GET /api/auth/oauth/google/callback
 * Validates state, exchanges code, verifies ID token, resolves UserIdentity,
 * issues the normal BKG session JWT.
 *
 * Never surfaces a 500: unexpected failures (e.g. database down) send the user
 * back to /login with a message instead.
 */
export async function GET(request: NextRequest) {
  try {
    return await completeGoogleOAuth(request);
  } catch (error) {
    const dbDown = isDatabaseUnavailableError(error);
    oauthDebug("unexpected_error", {
      name: error instanceof Error ? error.name : typeof error,
      dbDown,
    });
    return redirectWithOAuth(
      request,
      "/login",
      dbDown ? "service_unavailable" : "failed",
    );
  }
}

async function completeGoogleOAuth(request: NextRequest) {
  const ip = clientIpFromRequest(request);
  const gate = await gateAuthRateLimits(
    request,
    "GET /api/auth/oauth/google/callback",
    [{ policy: OAUTH_CALLBACK_IP, subject: ip }],
  );
  if (!gate.ok) return gate.response;

  if (!isGoogleOAuthConfigured()) {
    oauthDebug("not_configured");
    return redirectWithOAuth(request, "/login", "not_configured");
  }

  const config = getGoogleOAuthConfig();
  if (!config) {
    oauthDebug("config_null");
    return redirectWithOAuth(request, "/login", "not_configured");
  }

  const errorParam = request.nextUrl.searchParams.get("error");
  if (errorParam) {
    oauthDebug("provider_error", {
      error: errorParam,
      error_description: request.nextUrl.searchParams.get("error_description"),
    });
    return redirectWithOAuth(request, "/login", "failed");
  }

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  if (!code || !state) {
    oauthDebug("missing_code_or_state", {
      hasCode: Boolean(code),
      hasState: Boolean(state),
    });
    return redirectWithOAuth(request, "/login", "failed");
  }

  const consumed = await consumeOAuthState(state);
  if (!consumed) {
    oauthDebug("state_invalid_or_replayed");
    return redirectWithOAuth(request, "/login", "failed");
  }

  const exchanged = await exchangeGoogleAuthorizationCode({
    config,
    code,
    codeVerifier: consumed.codeVerifier,
  });
  if ("error" in exchanged) {
    oauthDebug("token_exchange_failed", {
      reason: exchanged.error,
      redirectUri: config.redirectUri,
      codeLen: code.length,
      verifierLen: consumed.codeVerifier.length,
    });
    return redirectWithOAuth(request, "/login", "failed");
  }

  const claims = await verifyGoogleIdToken({
    idToken: exchanged.idToken,
    clientId: config.clientId,
    nonce: consumed.nonce,
  });
  if (!claims) {
    oauthDebug("id_token_verify_failed");
    return redirectWithOAuth(request, "/login", "failed");
  }

  oauthDebug("claims_ok", {
    subLen: claims.sub.length,
    emailVerified: claims.emailVerified,
    hasEmail: Boolean(claims.email),
    mode: consumed.mode,
  });

  let sessionUserId: string | null = null;
  if (consumed.mode === "link") {
    const session = await getSessionUser();
    sessionUserId = session?.id ?? null;
    if (
      !sessionUserId ||
      !consumed.userId ||
      sessionUserId !== consumed.userId
    ) {
      oauthDebug("link_session_mismatch", {
        hasSession: Boolean(sessionUserId),
        stateUserBound: Boolean(consumed.userId),
      });
      return redirectWithOAuth(request, "/login", "link_required_session");
    }
  }

  const resolved = await resolveGoogleOAuthLogin({
    claims,
    mode: consumed.mode,
    sessionUserId,
    returnPath: consumed.returnPath,
  });

  if (!resolved.ok) {
    oauthDebug("resolve_failed", { code: resolved.code });
    return NextResponse.redirect(
      new URL(resolved.redirectTo, request.nextUrl.origin),
    );
  }

  const token = await issueSessionTokenForUser(resolved.user.id);
  if (!token) {
    oauthDebug("session_issue_failed", { userId: resolved.user.id });
    return redirectWithOAuth(request, "/login", "failed");
  }

  let redirectTo = resolved.redirectTo;
  if (consumed.mode === "login" && redirectTo === "/") {
    redirectTo = await resolvePostLoginPath(resolved.user);
  }

  oauthDebug("success", { redirectTo });
  const response = NextResponse.redirect(
    new URL(redirectTo, request.nextUrl.origin),
  );
  const isSecure = request.nextUrl.protocol === "https:";
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(isSecure));
  return response;
}
