/**
 * Slice 4 — rate-limit core (memory store for unit isolation).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkRateLimit,
  enforceRateLimits,
  normalizeEmailForRateLimit,
} from "@/server/security/rate-limit/check";
import {
  createMemoryRateLimitStore,
  resetRateLimitStoreForTests,
  setRateLimitStoreForTests,
} from "@/server/security/rate-limit/store";
import type { RateLimitPolicy } from "@/server/security/rate-limit/policies";
import { getClientIp } from "@/lib/http/client-ip";

const tiny: RateLimitPolicy = {
  name: "test:tiny",
  limit: 2,
  windowMs: 60_000,
  onStoreError: "deny",
};

const failOpen: RateLimitPolicy = {
  name: "test:open",
  limit: 1,
  windowMs: 60_000,
  onStoreError: "allow",
};

describe("normalizeEmailForRateLimit", () => {
  it("trims and lowercases like auth flows", () => {
    expect(normalizeEmailForRateLimit("  Ada@Example.COM ")).toBe(
      "ada@example.com",
    );
  });
});

describe("getClientIp", () => {
  it("uses the leftmost x-forwarded-for entry (Vercel client)", () => {
    const headers = new Headers({
      "x-forwarded-for": "203.0.113.10, 10.0.0.1",
    });
    expect(getClientIp(headers)).toBe("203.0.113.10");
  });

  it("falls back to x-real-ip then unknown", () => {
    expect(getClientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe(
      "198.51.100.2",
    );
    expect(getClientIp(new Headers())).toBe("unknown");
  });
});

describe("checkRateLimit / enforceRateLimits (memory)", () => {
  beforeEach(() => {
    setRateLimitStoreForTests(createMemoryRateLimitStore());
  });

  afterEach(() => {
    resetRateLimitStoreForTests();
  });

  it("allows requests under the limit and blocks over it", async () => {
    const now = 1_700_000_000_000;
    await expect(
      checkRateLimit(
        { policy: tiny, subject: "ip-a" },
        { nowMs: now },
      ),
    ).resolves.toEqual({ ok: true });
    await expect(
      checkRateLimit(
        { policy: tiny, subject: "ip-a" },
        { nowMs: now },
      ),
    ).resolves.toEqual({ ok: true });
    const blocked = await checkRateLimit(
      { policy: tiny, subject: "ip-a" },
      { nowMs: now },
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok && blocked.reason === "limited") {
      expect(blocked.retryAfterSec).toBeGreaterThan(0);
    }
  });

  it("isolates subjects (IP A does not consume IP B)", async () => {
    const now = 1_700_000_000_000;
    await checkRateLimit({ policy: tiny, subject: "ip-a" }, { nowMs: now });
    await checkRateLimit({ policy: tiny, subject: "ip-a" }, { nowMs: now });
    await expect(
      checkRateLimit({ policy: tiny, subject: "ip-b" }, { nowMs: now }),
    ).resolves.toEqual({ ok: true });
  });

  it("isolates normalized emails", async () => {
    const now = 1_700_000_000_000;
    const a = normalizeEmailForRateLimit("one@test.com");
    const b = normalizeEmailForRateLimit("two@test.com");
    await checkRateLimit({ policy: tiny, subject: a }, { nowMs: now });
    await checkRateLimit({ policy: tiny, subject: a }, { nowMs: now });
    await expect(
      checkRateLimit({ policy: tiny, subject: b }, { nowMs: now }),
    ).resolves.toEqual({ ok: true });
  });

  it("starts a fresh window after windowMs", async () => {
    const now = 1_700_000_000_000;
    await checkRateLimit({ policy: tiny, subject: "ip-a" }, { nowMs: now });
    await checkRateLimit({ policy: tiny, subject: "ip-a" }, { nowMs: now });
    const blocked = await checkRateLimit(
      { policy: tiny, subject: "ip-a" },
      { nowMs: now },
    );
    expect(blocked.ok).toBe(false);
    await expect(
      checkRateLimit(
        { policy: tiny, subject: "ip-a" },
        { nowMs: now + tiny.windowMs },
      ),
    ).resolves.toEqual({ ok: true });
  });

  it("enforceRateLimits returns the worst Retry-After when limited", async () => {
    const now = 1_700_000_000_000;
    const store = createMemoryRateLimitStore();
    setRateLimitStoreForTests(store);
    for (let i = 0; i < 3; i++) {
      await checkRateLimit(
        { policy: tiny, subject: "x" },
        { store, nowMs: now },
      );
    }
    const result = await enforceRateLimits(
      [{ policy: tiny, subject: "x" }],
      { store, nowMs: now },
    );
    expect(result.ok).toBe(false);
    if (!result.ok && result.reason === "limited") {
      expect(result.retryAfterSec).toBeGreaterThan(0);
    }
  });

  it("fail-open treats store errors as allow", async () => {
    const broken = {
      hit: async () => {
        throw new Error("down");
      },
    };
    const result = await checkRateLimit(
      { policy: failOpen, subject: "x" },
      { store: broken },
    );
    expect(result).toEqual({
      ok: false,
      reason: "unavailable",
      treatedAs: "allow",
      policy: failOpen.name,
    });
    const enforced = await enforceRateLimits(
      [{ policy: failOpen, subject: "x" }],
      { store: broken },
    );
    expect(enforced).toEqual({ ok: true });
  });

  it("fail-closed treats store errors as deny", async () => {
    const broken = {
      hit: async () => {
        throw new Error("down");
      },
    };
    const result = await enforceRateLimits(
      [{ policy: tiny, subject: "x" }],
      { store: broken },
    );
    expect(result).toMatchObject({
      ok: false,
      reason: "unavailable",
      treatedAs: "deny",
    });
  });
});
