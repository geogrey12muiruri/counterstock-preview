/**
 * Slice 3 — concurrent PASSWORD_RESET consumption against local Postgres when available.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import {
  generateRawAuthToken,
  hashAuthToken,
  PASSWORD_RESET_TTL_MS,
} from "@/server/identity/auth-token";
import { resetPasswordWithToken } from "@/server/identity/auth-service";

const databaseUrl =
  process.env.DATABASE_URL ??
  "postgresql://bkg:bkg@localhost:5435/bkg_stock?schema=public";

process.env.DATABASE_URL ??= databaseUrl;
process.env.DIRECT_URL ??= databaseUrl;

const prisma = new PrismaClient();
let skip = false;
let userId = "";
let rawToken = "";

describe("resetPasswordWithToken concurrency (integration)", () => {
  beforeAll(async () => {
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      skip = true;
      return;
    }

    const user = await prisma.user.create({
      data: {
        email: `pw-reset-race-${Date.now()}@test.local`,
        name: "PW Race",
        passwordHash: await bcrypt.hash("oldpass12", 4),
        status: "active",
        sessionVersion: 0,
      },
      select: { id: true },
    });
    userId = user.id;
    rawToken = generateRawAuthToken();
    await prisma.authToken.create({
      data: {
        userId,
        type: "PASSWORD_RESET",
        tokenHash: hashAuthToken(rawToken),
        expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
      },
    });
  }, 30_000);

  afterAll(async () => {
    if (userId) {
      await prisma.authToken.deleteMany({ where: { userId } }).catch(() => {});
      await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  it(
    "allows exactly one concurrent reset to succeed",
    async () => {
      if (skip) return;

      const [a, b] = await Promise.all([
        resetPasswordWithToken({ token: rawToken, password: "newpass123" }),
        resetPasswordWithToken({ token: rawToken, password: "otherpass1" }),
      ]);

      const successes = [a, b].filter((r) => r.ok);
      const failures = [a, b].filter((r) => !r.ok);
      expect(successes).toHaveLength(1);
      expect(failures).toHaveLength(1);

      const user = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { sessionVersion: true, passwordHash: true },
      });
      expect(user.sessionVersion).toBe(1);
      const matchesNew = await bcrypt.compare("newpass123", user.passwordHash!);
      const matchesOther = await bcrypt.compare(
        "otherpass1",
        user.passwordHash!,
      );
      expect(matchesNew !== matchesOther).toBe(true);
      expect(matchesNew || matchesOther).toBe(true);

      const token = await prisma.authToken.findFirstOrThrow({
        where: { userId, type: "PASSWORD_RESET" },
        select: { consumedAt: true },
      });
      expect(token.consumedAt).not.toBeNull();
    },
    30_000,
  );
});
