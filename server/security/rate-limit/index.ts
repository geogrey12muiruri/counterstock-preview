/**
 * Auth abuse protection — Postgres-backed fixed-window rate limits.
 */

export {
  enforceRateLimits,
  checkRateLimit,
  normalizeEmailForRateLimit,
  type RateLimitCheck,
  type RateLimitResult,
} from "./check";
export {
  clientIpFromRequest,
  gateAuthRateLimits,
  type AuthRateLimitGate,
} from "./gate";
export {
  getRateLimitStore,
  setRateLimitStoreForTests,
  resetRateLimitStoreForTests,
  createMemoryRateLimitStore,
  postgresRateLimitStore,
} from "./store";
