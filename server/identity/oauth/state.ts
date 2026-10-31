/**
 * Short-lived OAuth CSRF/PKCE state persistence (single-use).
 */

import { prisma } from "@/server/db/client";
import { OAUTH_STATE_TTL_MS } from "@/server/identity/oauth/config";
import {
  hashOAuthState,
  pkceChallengeS256,
  randomUrlSafe,
} from "@/server/identity/oauth/crypto";

export type OAuthMode = "login" | "link";

export type CreatedOAuthState = {
  rawState: string;
  codeVerifier: string;
  codeChallenge: string;
  nonce: string;
};

export type ConsumedOAuthState = {
  codeVerifier: string;
  mode: OAuthMode;
  userId: string | null;
  returnPath: string | null;
  nonce: string;
};

/**
 * Create single-use OAuth state. Nonce is embedded in the opaque state blob
 * after the pipe so we can validate the ID token without an extra column.
 * Format stored hashed: `${rawState}|${nonce}` is NOT stored — we store
 * hash(rawState) and keep nonce in returnPath? No — keep nonce in a dedicated
 * way: encode nonce into the opaque state string itself.
 *
 * Opaque state sent to Google: `${random}.${nonce}`
 * We hash the full opaque string for lookup; on consume we split nonce out.
 */
export async function createOAuthState(params: {
  mode: OAuthMode;
  userId?: string | null;
  returnPath?: string | null;
}): Promise<CreatedOAuthState> {
  const codeVerifier = randomUrlSafe(32);
  const codeChallenge = pkceChallengeS256(codeVerifier);
  const nonce = randomUrlSafe(24);
  const rawState = `${randomUrlSafe(24)}.${nonce}`;
  const stateHash = hashOAuthState(rawState);
  const expiresAt = new Date(Date.now() + OAUTH_STATE_TTL_MS);

  await prisma.oAuthState.create({
    data: {
      stateHash,
      codeVerifier,
      mode: params.mode,
      userId: params.userId ?? null,
      returnPath: params.returnPath ?? null,
      expiresAt,
    },
  });

  return { rawState, codeVerifier, codeChallenge, nonce };
}

export async function consumeOAuthState(
  rawState: string,
): Promise<ConsumedOAuthState | null> {
  if (!rawState || rawState.length > 512) return null;

  const stateHash = hashOAuthState(rawState);
  const now = new Date();

  try {
    const result = await prisma.$transaction(async (tx) => {
      const row = await tx.oAuthState.findUnique({
        where: { stateHash },
        select: {
          id: true,
          codeVerifier: true,
          mode: true,
          userId: true,
          returnPath: true,
          expiresAt: true,
          consumedAt: true,
        },
      });

      if (!row || row.consumedAt != null) return null;
      if (row.expiresAt.getTime() <= now.getTime()) return null;

      const updated = await tx.oAuthState.updateMany({
        where: { id: row.id, consumedAt: null },
        data: { consumedAt: now },
      });
      if (updated.count !== 1) return null;

      if (row.mode !== "login" && row.mode !== "link") return null;

      const nonce = rawState.includes(".")
        ? rawState.slice(rawState.indexOf(".") + 1)
        : null;
      if (!nonce) return null;

      return {
        codeVerifier: row.codeVerifier,
        mode: row.mode as OAuthMode,
        userId: row.userId,
        returnPath: row.returnPath,
        nonce,
      };
    });

    return result;
  } catch {
    return null;
  }
}
