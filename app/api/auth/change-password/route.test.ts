/**
 * Slice 3 — change-password route uses session identity only.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getSessionUser,
  changePasswordForUser,
  issueSessionTokenForUser,
} = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  changePasswordForUser: vi.fn(),
  issueSessionTokenForUser: vi.fn(),
}));

vi.mock("@/lib/auth/get-session", () => ({ getSessionUser }));
vi.mock("@/server/identity/auth-service", () => ({ changePasswordForUser }));
vi.mock("@/server/identity/issue-session", () => ({
  issueSessionTokenForUser,
}));
vi.mock("@/lib/auth/session-token", () => ({
  SESSION_COOKIE: "session_id",
  sessionCookieOptions: () => ({
    httpOnly: true,
    path: "/",
    maxAge: 86400,
  }),
}));

import { POST } from "@/app/api/auth/change-password/route";

function makeRequest(body: unknown) {
  const url = new URL("http://localhost/api/auth/change-password");
  return {
    json: async () => body,
    nextUrl: url,
  } as unknown as import("next/server").NextRequest;
}

describe("POST /api/auth/change-password", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated requests", async () => {
    getSessionUser.mockResolvedValue(null);
    const res = await POST(makeRequest({
      currentPassword: "oldpass12",
      newPassword: "newerpass1",
      userId: "victim",
    }));
    expect(res.status).toBe(401);
    expect(changePasswordForUser).not.toHaveBeenCalled();
  });

  it("changes password for the authenticated user only (ignores body userId)", async () => {
    getSessionUser.mockResolvedValue({
      id: "session-user",
      email: "a@test.com",
      name: "A",
      role: "user",
      image: null,
    });
    changePasswordForUser.mockResolvedValue({
      ok: true,
      userId: "session-user",
    });
    issueSessionTokenForUser.mockResolvedValue("new.jwt");

    const res = await POST(
      makeRequest({
        currentPassword: "oldpass12",
        newPassword: "newerpass1",
        userId: "other-user",
      }),
    );
    expect(res.status).toBe(200);
    expect(changePasswordForUser).toHaveBeenCalledWith("session-user", {
      currentPassword: "oldpass12",
      newPassword: "newerpass1",
    });
    expect(changePasswordForUser).not.toHaveBeenCalledWith(
      "other-user",
      expect.anything(),
    );
    expect(issueSessionTokenForUser).toHaveBeenCalledWith("session-user");
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("session_id=new.jwt");
  });
});
