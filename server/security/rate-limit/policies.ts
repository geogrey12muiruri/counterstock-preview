/**
 * Central auth abuse-protection policies (Slice 4).
 *
 * Fixed-window limits shared via Postgres so they apply across Vercel instances.
 * Values balance legitimate retries (shared NAT, typos) against email cost and
 * credential stuffing — not permanent account lockout.
 */

export type RateLimitOnStoreError = "allow" | "deny";

export type RateLimitPolicy = {
  /** Stable policy id — prefix of the storage bucket key. */
  name: string;
  /** Max hits allowed inside one window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
  /**
   * When the distributed store is unavailable:
   * - allow = fail-open (prefer availability)
   * - deny  = fail-closed (prefer abuse resistance / email cost)
   */
  onStoreError: RateLimitOnStoreError;
};

/** Registration — moderate; blocks automated org/user creation floods. */
export const REGISTER_IP: RateLimitPolicy = {
  name: "auth:register:ip",
  limit: 5,
  windowMs: 60 * 60 * 1000,
  onStoreError: "deny",
};

export const REGISTER_EMAIL: RateLimitPolicy = {
  name: "auth:register:email",
  limit: 3,
  windowMs: 60 * 60 * 1000,
  onStoreError: "deny",
};

/**
 * Login — throttle stuffing without account lockout.
 * IP allows shared-office NAT; email limits focused attacks.
 */
export const LOGIN_IP: RateLimitPolicy = {
  name: "auth:login:ip",
  limit: 40,
  windowMs: 15 * 60 * 1000,
  onStoreError: "allow",
};

export const LOGIN_EMAIL: RateLimitPolicy = {
  name: "auth:login:email",
  limit: 12,
  windowMs: 15 * 60 * 1000,
  onStoreError: "allow",
};

/**
 * Forgot-password — strict (email cost).
 * Email dimension always applied to the submitted address (enumeration-safe).
 */
export const FORGOT_IP: RateLimitPolicy = {
  name: "auth:forgot:ip",
  limit: 8,
  windowMs: 60 * 60 * 1000,
  onStoreError: "deny",
};

export const FORGOT_EMAIL: RateLimitPolicy = {
  name: "auth:forgot:email",
  limit: 5,
  windowMs: 60 * 60 * 1000,
  onStoreError: "deny",
};

/**
 * Verification resend — broader than the 60s AuthToken cooldown.
 * Cooldown remains authoritative for pending accounts.
 */
export const RESEND_IP: RateLimitPolicy = {
  name: "auth:resend:ip",
  limit: 10,
  windowMs: 60 * 60 * 1000,
  onStoreError: "deny",
};

export const RESEND_EMAIL: RateLimitPolicy = {
  name: "auth:resend:email",
  limit: 8,
  windowMs: 60 * 60 * 1000,
  onStoreError: "deny",
};

/** Reset attempts — IP only; tokens remain high-entropy. */
export const RESET_IP: RateLimitPolicy = {
  name: "auth:reset:ip",
  limit: 20,
  windowMs: 15 * 60 * 1000,
  onStoreError: "allow",
};

/** Email verification link hits. */
export const VERIFY_IP: RateLimitPolicy = {
  name: "auth:verify:ip",
  limit: 30,
  windowMs: 15 * 60 * 1000,
  onStoreError: "allow",
};

/**
 * OAuth start — throttle initiation floods.
 * Fail-open: availability preferred over blocking legitimate redirects.
 */
export const OAUTH_START_IP: RateLimitPolicy = {
  name: "auth:oauth:start:ip",
  limit: 30,
  windowMs: 15 * 60 * 1000,
  onStoreError: "allow",
};

/**
 * OAuth callback — moderate; avoid accidental DoS of returning users.
 * Cryptographic state/code remain primary abuse controls.
 */
export const OAUTH_CALLBACK_IP: RateLimitPolicy = {
  name: "auth:oauth:callback:ip",
  limit: 60,
  windowMs: 15 * 60 * 1000,
  onStoreError: "allow",
};
