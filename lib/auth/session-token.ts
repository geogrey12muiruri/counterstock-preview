import { SignJWT, jwtVerify } from "jose";
import { getServerEnv } from "@/lib/env";

export const SESSION_COOKIE = "session_id";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24; // 1 day

export type SessionTokenClaims = {
  userId: string;
  /** Session version — must match User.sessionVersion. */
  sv: number;
};

function secretKey() {
  return new TextEncoder().encode(getServerEnv().JWT_SECRET);
}

/**
 * JWT payload is identity + session version only.
 * Role/membership/org always from DB.
 */
export async function signSessionToken(
  userId: string,
  sessionVersion: number,
): Promise<string> {
  if (!Number.isInteger(sessionVersion) || sessionVersion < 0) {
    throw new Error("Invalid sessionVersion for JWT.");
  }
  return new SignJWT({ userId, sv: sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(secretKey());
}

/**
 * Verify signature and extract claims.
 * Missing `sv` is treated as 0 for deploy compatibility with pre-Slice-2 JWTs
 * while User.sessionVersion remains 0. After any bump, those JWTs fail.
 */
export async function verifySessionToken(
  token: string,
): Promise<SessionTokenClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey());
    const userId = payload.userId;
    if (typeof userId !== "string" || !userId) return null;

    let sv = 0;
    if (typeof payload.sv === "number" && Number.isInteger(payload.sv)) {
      sv = payload.sv;
    } else if (payload.sv !== undefined) {
      return null;
    }

    return { userId, sv };
  } catch {
    return null;
  }
}

export function sessionCookieOptions(isSecure: boolean) {
  return {
    httpOnly: true,
    secure: isSecure,
    sameSite: "lax" as const,
    maxAge: SESSION_MAX_AGE_SECONDS,
    path: "/",
  };
}
