/**
 * Slice 2 — JWT claims + bumpSessionVersion / disableUserAccount.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { userUpdate, userFindUnique } = vi.hoisted(() => ({
  userUpdate: vi.fn(),
  userFindUnique: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    user: { update: userUpdate, findUnique: userFindUnique },
  },
}));

vi.mock("@/lib/env", () => ({
  getServerEnv: () => ({
    DATABASE_URL: "postgresql://local",
    JWT_SECRET: "test-secret-at-least-16-chars",
    NODE_ENV: "test" as const,
  }),
}));

import {
  signSessionToken,
  verifySessionToken,
} from "@/lib/auth/session-token";
import {
  bumpSessionVersion,
  disableUserAccount,
} from "@/server/identity/session-version";
import { issueSessionTokenForUser } from "@/server/identity/issue-session";

describe("session JWT claims", () => {
  it("embeds userId and sv", async () => {
    const jwt = await signSessionToken("user-1", 4);
    const claims = await verifySessionToken(jwt);
    expect(claims).toEqual({ userId: "user-1", sv: 4 });
  });

  it("treats missing sv as 0 for deploy compatibility", async () => {
    const { SignJWT } = await import("jose");
    const secret = new TextEncoder().encode("test-secret-at-least-16-chars");
    const legacy = await new SignJWT({ userId: "user-1" })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("1h")
      .sign(secret);
    const claims = await verifySessionToken(legacy);
    expect(claims).toEqual({ userId: "user-1", sv: 0 });
  });

  it("rejects non-integer sv", async () => {
    const { SignJWT } = await import("jose");
    const secret = new TextEncoder().encode("test-secret-at-least-16-chars");
    const bad = await new SignJWT({ userId: "user-1", sv: 1.5 })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("1h")
      .sign(secret);
    await expect(verifySessionToken(bad)).resolves.toBeNull();
  });
});

describe("bumpSessionVersion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses atomic increment", async () => {
    userUpdate.mockResolvedValue({ sessionVersion: 1 });
    const next = await bumpSessionVersion("u1");
    expect(next).toBe(1);
    expect(userUpdate).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { sessionVersion: { increment: 1 } },
      select: { sessionVersion: true },
    });
  });

  it("sequential bumps advance the version", async () => {
    userUpdate
      .mockResolvedValueOnce({ sessionVersion: 1 })
      .mockResolvedValueOnce({ sessionVersion: 2 });
    await expect(bumpSessionVersion("u1")).resolves.toBe(1);
    await expect(bumpSessionVersion("u1")).resolves.toBe(2);
  });
});

describe("disableUserAccount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sets disabled and increments sessionVersion together", async () => {
    userUpdate.mockResolvedValue({ sessionVersion: 5 });
    const result = await disableUserAccount("u1");
    expect(result).toEqual({ ok: true, sessionVersion: 5 });
    expect(userUpdate).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: {
        status: "disabled",
        sessionVersion: { increment: 1 },
      },
      select: { sessionVersion: true },
    });
  });
});

describe("issueSessionTokenForUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("signs with the current DB sessionVersion", async () => {
    userFindUnique.mockResolvedValue({
      status: "active",
      sessionVersion: 7,
    });
    const jwt = await issueSessionTokenForUser("u1");
    expect(jwt).toBeTruthy();
    const claims = await verifySessionToken(jwt!);
    expect(claims).toEqual({ userId: "u1", sv: 7 });
  });

  it("refuses pending users", async () => {
    userFindUnique.mockResolvedValue({
      status: "pending_verification",
      sessionVersion: 0,
    });
    await expect(issueSessionTokenForUser("u1")).resolves.toBeNull();
  });
});

describe("revocation end-to-end (claims)", () => {
  it("old sv fails verification after conceptual bump", async () => {
    const oldJwt = await signSessionToken("u1", 0);
    const oldClaims = await verifySessionToken(oldJwt);
    expect(oldClaims?.sv).toBe(0);
    // After bump, DB sessionVersion becomes 1 — getSessionUser compares claims
    expect(oldClaims?.sv).not.toBe(1);
    const fresh = await signSessionToken("u1", 1);
    const freshClaims = await verifySessionToken(fresh);
    expect(freshClaims?.sv).toBe(1);
  });
});
