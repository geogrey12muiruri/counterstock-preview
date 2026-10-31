/**
 * PKCE (S256) + OAuth state / nonce helpers.
 */

import { createHash, randomBytes } from "node:crypto";

export function randomUrlSafe(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function pkceChallengeS256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function hashOAuthState(rawState: string): string {
  return createHash("sha256").update(rawState).digest("hex");
}
