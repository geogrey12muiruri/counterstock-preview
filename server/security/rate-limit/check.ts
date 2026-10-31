/**
 * Rate-limit enforcement — policy + distributed store.
 */

import type { RateLimitPolicy } from "./policies";
import { getRateLimitStore, type RateLimitStore } from "./store";

export type RateLimitAllowed = {
  ok: true;
};

export type RateLimitBlocked = {
  ok: false;
  reason: "limited";
  retryAfterSec: number;
  policy: string;
};

export type RateLimitUnavailable = {
  ok: false;
  reason: "unavailable";
  /** Effective decision after applying policy.onStoreError */
  treatedAs: "allow" | "deny";
  policy: string;
};

export type RateLimitResult =
  | RateLimitAllowed
  | RateLimitBlocked
  | RateLimitUnavailable;

export type RateLimitCheck = {
  policy: RateLimitPolicy;
  /** Subject dimension (ip, normalized email, etc.) — never raw tokens/passwords. */
  subject: string;
};

function bucketId(policy: RateLimitPolicy, subject: string, nowMs: number): {
  id: string;
  expiresAt: Date;
} {
  const slot = Math.floor(nowMs / policy.windowMs);
  const safeSubject = subject.trim().toLowerCase().slice(0, 200) || "empty";
  return {
    id: `${policy.name}:${safeSubject}:${slot}`,
    expiresAt: new Date((slot + 1) * policy.windowMs),
  };
}

/**
 * Increment one policy/subject bucket and evaluate the limit.
 */
export async function checkRateLimit(
  check: RateLimitCheck,
  options?: { store?: RateLimitStore; nowMs?: number },
): Promise<RateLimitResult> {
  const store = options?.store ?? getRateLimitStore();
  const nowMs = options?.nowMs ?? Date.now();
  const { policy, subject } = check;
  const { id, expiresAt } = bucketId(policy, subject, nowMs);

  try {
    const hit = await store.hit(id, expiresAt);
    if (hit.count > policy.limit) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil((hit.expiresAt.getTime() - nowMs) / 1000),
      );
      return {
        ok: false,
        reason: "limited",
        retryAfterSec,
        policy: policy.name,
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      reason: "unavailable",
      treatedAs: policy.onStoreError,
      policy: policy.name,
    };
  }
}

/**
 * Evaluate multiple checks. First blocking result wins.
 * Unavailable+deny blocks; unavailable+allow continues.
 */
export async function enforceRateLimits(
  checks: RateLimitCheck[],
  options?: { store?: RateLimitStore; nowMs?: number },
): Promise<RateLimitResult> {
  let worstRetryAfter = 0;
  let blockedPolicy = "";

  for (const check of checks) {
    const result = await checkRateLimit(check, options);
    if (result.ok) continue;

    if (result.reason === "unavailable") {
      if (result.treatedAs === "deny") {
        return result;
      }
      continue;
    }

    if (result.retryAfterSec > worstRetryAfter) {
      worstRetryAfter = result.retryAfterSec;
      blockedPolicy = result.policy;
    }
  }

  if (worstRetryAfter > 0) {
    return {
      ok: false,
      reason: "limited",
      retryAfterSec: worstRetryAfter,
      policy: blockedPolicy,
    };
  }

  return { ok: true };
}

/** Normalize email for limiter keys — matches app login/register (trim + lower). */
export function normalizeEmailForRateLimit(email: string): string {
  return email.trim().toLowerCase();
}
