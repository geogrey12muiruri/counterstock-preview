/**
 * Route helper — enforce auth rate limits and map to HTTP responses.
 */

import type { NextRequest, NextResponse } from "next/server";
import { getClientIp } from "@/lib/http/client-ip";
import {
  enforceRateLimits,
  type RateLimitCheck,
} from "./check";
import { logRateLimitEvent, rateLimitRejectedResponse } from "./respond";

export type AuthRateLimitGate =
  | { ok: true }
  | { ok: false; response: NextResponse };

export async function gateAuthRateLimits(
  _request: NextRequest,
  route: string,
  checks: RateLimitCheck[],
): Promise<AuthRateLimitGate> {
  const result = await enforceRateLimits(checks);
  if (result.ok) return { ok: true };

  if (result.reason === "unavailable") {
    logRateLimitEvent({
      route,
      result:
        result.treatedAs === "deny"
          ? "unavailable_deny"
          : "unavailable_allow",
      policy: result.policy,
    });
    if (result.treatedAs === "allow") {
      return { ok: true };
    }
    return { ok: false, response: rateLimitRejectedResponse(result) };
  }

  logRateLimitEvent({
    route,
    result: "limited",
    policy: result.policy,
  });
  return { ok: false, response: rateLimitRejectedResponse(result) };
}

export function clientIpFromRequest(request: NextRequest): string {
  return getClientIp(request.headers);
}
