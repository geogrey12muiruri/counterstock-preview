/**
 * Google OAuth 2.0 + OpenID Connect helpers.
 *
 * Validates ID tokens cryptographically via Google JWKS (issuer, audience,
 * signature, expiry, nonce). Does not persist provider access/refresh tokens.
 */

import dns from "node:dns";
import { createRemoteJWKSet, jwtVerify } from "jose";
import {
  GOOGLE_AUTH_URL,
  GOOGLE_ISSUERS,
  GOOGLE_JWKS_URL,
  GOOGLE_SCOPES,
  GOOGLE_TOKEN_URL,
  type GoogleOAuthConfig,
} from "@/server/identity/oauth/config";

// Prefer IPv4 for Google API calls — undici "fetch failed" is common when
// the host has broken/partial IPv6 connectivity to Google.
if (typeof dns.setDefaultResultOrder === "function") {
  dns.setDefaultResultOrder("ipv4first");
}

const googleJwks = createRemoteJWKSet(new URL(GOOGLE_JWKS_URL));

export type GoogleIdClaims = {
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
};

export function buildGoogleAuthorizationUrl(params: {
  config: GoogleOAuthConfig;
  state: string;
  codeChallenge: string;
  nonce: string;
}): string {
  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set("client_id", params.config.clientId);
  url.searchParams.set("redirect_uri", params.config.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GOOGLE_SCOPES);
  url.searchParams.set("state", params.state);
  url.searchParams.set("nonce", params.nonce);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

function formatFetchError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const parts = [err.message];
  const cause = (err as Error & { cause?: unknown }).cause;
  if (cause instanceof Error) {
    parts.push(cause.message);
    const code = (cause as NodeJS.ErrnoException).code;
    if (code) parts.push(`code=${code}`);
  } else if (cause && typeof cause === "object") {
    const c = cause as { message?: string; code?: string; errors?: unknown };
    if (c.message) parts.push(c.message);
    if (c.code) parts.push(`code=${c.code}`);
    if (Array.isArray(c.errors)) {
      for (const nested of c.errors) {
        if (nested instanceof Error) {
          parts.push(nested.message);
          const nestedCode = (nested as NodeJS.ErrnoException).code;
          if (nestedCode) parts.push(`code=${nestedCode}`);
        }
      }
    }
  }
  return parts.join(" | ");
}

/**
 * Token exchange via Node https — more reliable than undici fetch on some
 * local IPv6/DNS setups where `fetch()` throws a bare "fetch failed".
 */
async function postGoogleTokenForm(
  body: URLSearchParams,
): Promise<{ ok: boolean; status: number; text: string }> {
  const { request } = await import("node:https");
  const payload = body.toString();

  return new Promise((resolve, reject) => {
    const req = request(
      GOOGLE_TOKEN_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Content-Length": Buffer.byteLength(payload),
          Accept: "application/json",
        },
        family: 4,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(chunk as Buffer));
        res.on("end", () => {
          resolve({
            ok: (res.statusCode ?? 500) >= 200 && (res.statusCode ?? 500) < 300,
            status: res.statusCode ?? 500,
            text: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

export async function exchangeGoogleAuthorizationCode(params: {
  config: GoogleOAuthConfig;
  code: string;
  codeVerifier: string;
}): Promise<{ idToken: string } | { error: string }> {
  const body = new URLSearchParams({
    code: params.code,
    client_id: params.config.clientId,
    client_secret: params.config.clientSecret,
    redirect_uri: params.config.redirectUri,
    grant_type: "authorization_code",
    code_verifier: params.codeVerifier,
  });

  let status: number;
  let rawText: string;
  try {
    const result = await postGoogleTokenForm(body);
    status = result.status;
    rawText = result.text;
  } catch (err) {
    const message = formatFetchError(err);
    console.error("[oauth:google] token_exchange_network_error", message);
    return { error: `network: ${message}` };
  }

  let json: unknown = null;
  try {
    json = rawText ? JSON.parse(rawText) : null;
  } catch {
    json = null;
  }

  if (!(status >= 200 && status < 300)) {
    const errObj =
      json && typeof json === "object"
        ? (json as { error?: string; error_description?: string })
        : {};
    const googleError =
      [errObj.error, errObj.error_description].filter(Boolean).join(": ") ||
      `http_${status}`;
    if (process.env.NODE_ENV !== "production") {
      console.error("[oauth:google] token_exchange_rejected", {
        status,
        googleError,
        redirectUri: params.config.redirectUri,
        clientIdSuffix: params.config.clientId.slice(-24),
        codeVerifierLen: params.codeVerifier.length,
      });
    } else {
      console.error("[oauth:google] token_exchange_rejected", {
        status,
        googleError,
        redirectUri: params.config.redirectUri,
      });
    }
    return { error: googleError };
  }

  if (
    !json ||
    typeof json !== "object" ||
    typeof (json as { id_token?: unknown }).id_token !== "string"
  ) {
    if (process.env.NODE_ENV !== "production") {
      console.error("[oauth:google] missing_id_token", {
        status,
        keys:
          json && typeof json === "object" ? Object.keys(json as object) : [],
      });
    }
    return { error: "missing_id_token" };
  }

  return { idToken: (json as { id_token: string }).id_token };
}

export async function verifyGoogleIdToken(params: {
  idToken: string;
  clientId: string;
  nonce: string;
}): Promise<GoogleIdClaims | null> {
  try {
    const { payload } = await jwtVerify(params.idToken, googleJwks, {
      issuer: [...GOOGLE_ISSUERS],
      audience: params.clientId,
    });

    if (typeof payload.nonce !== "string" || payload.nonce !== params.nonce) {
      if (process.env.NODE_ENV !== "production") {
        console.error("[oauth:google] id_token_nonce_mismatch", {
          hasNonce: typeof payload.nonce === "string",
        });
      }
      return null;
    }

    const sub = payload.sub;
    if (typeof sub !== "string" || !sub) return null;

    const email =
      typeof payload.email === "string" && payload.email.includes("@")
        ? payload.email.toLowerCase()
        : null;

    const emailVerified =
      payload.email_verified === true || payload.email_verified === "true";

    const name =
      typeof payload.name === "string" && payload.name.trim()
        ? payload.name.trim().slice(0, 120)
        : null;

    const picture =
      typeof payload.picture === "string" ? payload.picture : null;

    return {
      sub,
      email,
      emailVerified,
      name,
      picture,
    };
  } catch (err) {
    if (process.env.NODE_ENV !== "production") {
      console.error(
        "[oauth:google] id_token_verify_failed",
        err instanceof Error ? err.message : err,
      );
    }
    return null;
  }
}
