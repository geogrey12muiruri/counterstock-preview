/**
 * Slice 1 — getSessionUser rejects non-active accounts.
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

vi.mock("@/lib/auth/session-token", () => ({
  SESSION_COOKIE: "session_id",
  verifySessionToken,
}));

vi.mock("@/server/db/client", () => ({
  prisma: { user: { findUnique } },
}));

import { getSessionUser } from "@/lib/auth/get-session";

describe("getSessionUser lifecycle gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieGet.mockReturnValue({ value: "jwt" });
    verifySessionToken.mockResolvedValue({ userId: "u1", sv: 0 });
  });

  it("returns active users", async () => {
    findUnique.mockResolvedValue({
      id: "u1",
      email: "a@test.com",
      name: "A",
      role: "user",
      image: null,
      status: "active",
      sessionVersion: 0,
    });
    await expect(getSessionUser()).resolves.toMatchObject({ id: "u1" });
  });

  it("rejects pending_verification even with a valid JWT", async () => {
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

  it("rejects disabled users", async () => {
    findUnique.mockResolvedValue({
      id: "u1",
      email: "a@test.com",
      name: "A",
      role: "user",
      image: null,
      status: "disabled",
      sessionVersion: 0,
    });
    await expect(getSessionUser()).resolves.toBeNull();
  });
});
