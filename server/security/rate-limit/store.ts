/**
 * Rate-limit storage — Postgres (production) and injectable memory (tests only).
 */

import { prisma } from "@/server/db/client";

export type RateLimitHitResult = {
  count: number;
  expiresAt: Date;
};

export type RateLimitStore = {
  hit(bucketId: string, expiresAt: Date): Promise<RateLimitHitResult>;
};

/**
 * Atomic fixed-window increment shared across all app instances via Neon/Postgres.
 */
export const postgresRateLimitStore: RateLimitStore = {
  async hit(bucketId, expiresAt) {
    const rows = await prisma.$queryRaw<
      Array<{ count: number; expiresAt: Date }>
    >`
      INSERT INTO "RateLimitBucket" ("id", "count", "expiresAt", "updatedAt")
      VALUES (${bucketId}, 1, ${expiresAt}, NOW())
      ON CONFLICT ("id") DO UPDATE
      SET "count" = "RateLimitBucket"."count" + 1,
          "updatedAt" = NOW()
      RETURNING "count", "expiresAt"
    `;
    const row = rows[0];
    if (!row) {
      throw new Error("RateLimitBucket hit returned no row.");
    }
    return {
      count: Number(row.count),
      expiresAt: new Date(row.expiresAt),
    };
  },
};

/**
 * In-memory store for unit tests only — NOT production protection.
 */
export function createMemoryRateLimitStore(): RateLimitStore {
  const buckets = new Map<string, { count: number; expiresAt: Date }>();
  return {
    async hit(bucketId, expiresAt) {
      const existing = buckets.get(bucketId);
      if (!existing) {
        const created = { count: 1, expiresAt };
        buckets.set(bucketId, created);
        return { ...created };
      }
      existing.count += 1;
      return { count: existing.count, expiresAt: existing.expiresAt };
    },
  };
}

let activeStore: RateLimitStore = postgresRateLimitStore;

export function getRateLimitStore(): RateLimitStore {
  return activeStore;
}

/** Test hook — swap store (memory) without touching production defaults. */
export function setRateLimitStoreForTests(store: RateLimitStore): void {
  activeStore = store;
}

export function resetRateLimitStoreForTests(): void {
  activeStore = postgresRateLimitStore;
}
