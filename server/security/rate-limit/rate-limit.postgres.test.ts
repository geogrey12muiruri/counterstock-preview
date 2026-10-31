/**
 * Slice 4 — Postgres store shared across invocations (integration).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { checkRateLimit } from "@/server/security/rate-limit/check";
import { postgresRateLimitStore } from "@/server/security/rate-limit/store";
import type { RateLimitPolicy } from "@/server/security/rate-limit/policies";

const databaseUrl =
  process.env.DATABASE_URL ??
  "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";

process.env.DATABASE_URL ??= databaseUrl;
process.env.DIRECT_URL ??= databaseUrl;

const prisma = new PrismaClient();
let skip = false;

const policy: RateLimitPolicy = {
  name: "test:pg:shared",
  limit: 2,
  windowMs: 60 * 60 * 1000,
  onStoreError: "deny",
};

const subject = `vitest-${Date.now()}`;

describe("postgresRateLimitStore concurrency (integration)", () => {
  beforeAll(async () => {
    try {
      await prisma.$queryRaw`SELECT 1 FROM "RateLimitBucket" LIMIT 1`;
    } catch {
      skip = true;
    }
  }, 15_000);

  afterAll(async () => {
    if (!skip) {
      await prisma.rateLimitBucket
        .deleteMany({ where: { id: { startsWith: `${policy.name}:${subject}` } } })
        .catch(() => {});
    }
    await prisma.$disconnect();
  });

  it(
    "shares counters across separate checkRateLimit invocations",
    async () => {
      if (skip) return;
      const now = Date.now();
      const a = await checkRateLimit(
        { policy, subject },
        { store: postgresRateLimitStore, nowMs: now },
      );
      const b = await checkRateLimit(
        { policy, subject },
        { store: postgresRateLimitStore, nowMs: now },
      );
      const c = await checkRateLimit(
        { policy, subject },
        { store: postgresRateLimitStore, nowMs: now },
      );
      expect(a.ok).toBe(true);
      expect(b.ok).toBe(true);
      expect(c.ok).toBe(false);
      if (!c.ok) expect(c.reason).toBe("limited");
    },
    20_000,
  );
});
