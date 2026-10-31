/**
 * HTTP helpers for auth rate-limit responses.
 */

import { NextResponse } from "next/server";
import type { RateLimitResult } from "./check";

const GENERIC_LIMIT_MESSAGE =
  "Too many requests. Please wait a moment and try again.";

/**
 * Build a 429 response when limited, or a 503 when the store failed closed.
 * Does not echo policy internals or account existence.
 */
export function rateLimitRejectedResponse(
  result: Extract<RateLimitResult, { ok: false }>,
): NextResponse {
  if (result.reason === "unavailable") {
    return NextResponse.json(
      { error: "Service temporarily unavailable. Please try again shortly." },
      { status: 503 },
    );
  }

  const headers = new Headers();
  headers.set("Retry-After", String(result.retryAfterSec));
  return NextResponse.json(
    { error: GENERIC_LIMIT_MESSAGE },
    { status: 429, headers },
  );
}

/** Minimal operational log — never passwords, tokens, JWTs, or cookies. */
export function logRateLimitEvent(params: {
  route: string;
  result: "limited" | "unavailable_deny" | "unavailable_allow";
  policy?: string;
}): void {
  console.info(
    `[auth:rate-limit] route=${params.route} result=${params.result}${
      params.policy ? ` policy=${params.policy}` : ""
    }`,
  );
}
