/**
 * Auth token helpers — raw tokens never persisted; only SHA-256 hashes.
 */

import { createHash, randomBytes } from "node:crypto";
import type { AuthTokenType, Prisma } from "@prisma/client";

/** Email verification links expire after 24 hours. */
export const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;

/** Password-reset links expire after 1 hour (shorter than verification). */
export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;

/** Narrow resend cooldown — not full Slice 4 abuse protection. */
export const EMAIL_VERIFICATION_RESEND_COOLDOWN_MS = 60 * 1000;

export function hashAuthToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/** Cryptographically secure URL-safe token (~256 bits). */
export function generateRawAuthToken(): string {
  return randomBytes(32).toString("base64url");
}

export function authTokenExpiresAt(
  ttlMs: number = EMAIL_VERIFICATION_TTL_MS,
): Date {
  return new Date(Date.now() + ttlMs);
}

type Tx = Prisma.TransactionClient;

/**
 * Invalidate prior tokens of the same type, then create a hashed token.
 * Returns the raw token for delivery only — never log or persist it.
 */
export async function issueAuthToken(
  tx: Tx,
  params: {
    userId: string;
    type: AuthTokenType;
    ttlMs?: number;
  },
): Promise<{ rawToken: string; expiresAt: Date }> {
  const now = new Date();
  await tx.authToken.updateMany({
    where: {
      userId: params.userId,
      type: params.type,
      consumedAt: null,
    },
    data: { consumedAt: now },
  });

  const rawToken = generateRawAuthToken();
  const expiresAt = authTokenExpiresAt(params.ttlMs);
  await tx.authToken.create({
    data: {
      userId: params.userId,
      type: params.type,
      tokenHash: hashAuthToken(rawToken),
      expiresAt,
    },
  });

  return { rawToken, expiresAt };
}
