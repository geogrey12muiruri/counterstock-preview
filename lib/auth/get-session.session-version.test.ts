/**
 * Slice 2 — sessionVersion JWT validation & revocation.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { cookieGet, findUnique, verifySessionToken } = vi.hoisted(() => ({
  cookieGet: vi.fn(),
  findUnique: vi.fn(),
  verifySessionToken: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: cookieGet }),
}));

vi.mock("@/lib/auth/session-token", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth/session-token")>(
    "@/lib/auth/session-token",
  );
  return {
    ...actual,
    verifySessionToken,
  };
});

vi.mock("@/server/db/client", () => ({
  prisma: { user: { findUnique } },
}));

import { getSessionUser } from "@/lib/auth/get-session";

describe("getSessionUser sessionVersion gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieGet.mockReturnValue({ value: "jwt" });
  });

  it("accepts matching sv for active users", async () => {
    verifySessionToken.mockResolvedValue({ userId: "u1", sv: 3 });
    findUnique.mockResolvedValue({
      id: "u1",
      email: "a@test.com",
      name: "A",
      role: "user",
      image: null,
      status: "active",
      sessionVersion: 3,
    });
    await expect(getSessionUser()).resolves.toMatchObject({ id: "u1" });
  });

  it("rejects mismatched sv", async () => {
    verifySessionToken.mockResolvedValue({ userId: "u1", sv: 0 });
    findUnique.mockResolvedValue({
      id: "u1",
      email: "a@test.com",
      name: "A",
      role: "user",
      image: null,
      status: "active",
      sessionVersion: 1,
    });
    await expect(getSessionUser()).resolves.toBeNull();
  });

  it("rejects pending users even with matching sv", async () => {
    verifySessionToken.mockResolvedValue({ userId: "u1", sv: 0 });
    findUnique.mockResolvedValue({
      id: "u1",
      email: "a@test.com",
      name: "A",
      role: "user",
      image: null,
      status: "pending_verification",
      sessionVersion: 0,
    });
    await expect(getSessionUser()).resolves.toBeNull();
  });

  it("rejects disabled users even with matching sv", async () => {
    verifySessionToken.mockResolvedValue({ userId: "u1", sv: 2 });
    findUnique.mockResolvedValue({
      id: "u1",
      email: "a@test.com",
      name: "A",
      role: "user",
      image: null,
      status: "disabled",
      sessionVersion: 2,
    });
    await expect(getSessionUser()).resolves.toBeNull();
  });
});
