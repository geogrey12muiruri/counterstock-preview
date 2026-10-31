/**
 * Slice 2 — concurrent sessionVersion bumps against local Postgres when available.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { bumpSessionVersion } from "@/server/identity/session-version";

const databaseUrl =
  process.env.DATABASE_URL ??
  "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";

process.env.DATABASE_URL ??= databaseUrl;
process.env.DIRECT_URL ??= databaseUrl;

const prisma = new PrismaClient();
let skip = false;
let userId = "";

describe("bumpSessionVersion concurrency (integration)", () => {
  beforeAll(async () => {
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      skip = true;
      return;
    }
    const user = await prisma.user.create({
      data: {
        email: `sv-concurrency-${Date.now()}@test.local`,
        name: "SV Concurrent",
        passwordHash: "x",
        status: "active",
        sessionVersion: 0,
      },
      select: { id: true },
    });
    userId = user.id;
  });

  afterAll(async () => {
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  it("two concurrent bumps reach version 2", async () => {
    if (skip) return;
    const [a, b] = await Promise.all([
      bumpSessionVersion(userId),
      bumpSessionVersion(userId),
    ]);
    const versions = [a, b].sort((x, y) => x - y);
    expect(versions).toEqual([1, 2]);
    const row = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { sessionVersion: true },
    });
    expect(row.sessionVersion).toBe(2);
  });
});
