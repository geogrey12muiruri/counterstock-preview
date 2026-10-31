/**
 * Slice 4 — auth routes apply rate limits before side effects.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  registerUser,
  authenticateUser,
  requestPasswordReset,
  resendVerificationEmail,
  resetPasswordWithToken,
  isSelfServeEnabled,
} = vi.hoisted(() => ({
  registerUser: vi.fn(),
  authenticateUser: vi.fn(),
  requestPasswordReset: vi.fn(),
  resendVerificationEmail: vi.fn(),
  resetPasswordWithToken: vi.fn(),
  isSelfServeEnabled: vi.fn(() => true),
}));

vi.mock("@/server/identity/auth-service", () => ({
  registerUser,
  authenticateUser,
  requestPasswordReset,
  resendVerificationEmail,
  resetPasswordWithToken,
}));

vi.mock("@/lib/onboarding/self-serve", () => ({
  isSelfServeEnabled,
}));

vi.mock("@/server/identity/issue-session", () => ({
  issueSessionTokenForUser: vi.fn(async () => "jwt"),
}));

vi.mock("@/lib/auth/post-login-path", () => ({
  resolvePostLoginPath: vi.fn(async () => "/workspace/overview"),
}));

vi.mock("@/lib/auth/session-token", () => ({
  SESSION_COOKIE: "session_id",
  sessionCookieOptions: () => ({ httpOnly: true, path: "/", maxAge: 86400 }),
}));

import {
  createMemoryRateLimitStore,
  resetRateLimitStoreForTests,
  setRateLimitStoreForTests,
} from "@/server/security/rate-limit";
import { POST as registerPost } from "@/app/api/auth/register/route";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as forgotPost } from "@/app/api/auth/forgot-password/route";
import { POST as resendPost } from "@/app/api/auth/resend-verification/route";
import { POST as resetPost } from "@/app/api/auth/reset-password/route";
import {
  FORGOT_EMAIL,
  FORGOT_IP,
  LOGIN_EMAIL,
  LOGIN_IP,
  REGISTER_EMAIL,
  REGISTER_IP,
  RESEND_EMAIL,
  RESEND_IP,
  RESET_IP,
} from "@/server/security/rate-limit/policies";

function req(url: string, body: unknown, ip = "203.0.113.50") {
  return {
    json: async () => body,
    nextUrl: new URL(url),
    headers: new Headers({ "x-forwarded-for": ip }),
  } as unknown as import("next/server").NextRequest;
}

async function burn(policyLimit: number, call: () => Promise<Response>) {
  for (let i = 0; i < policyLimit; i++) {
    const res = await call();
    expect(res.status).not.toBe(429);
  }
}

describe("auth route rate limits", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setRateLimitStoreForTests(createMemoryRateLimitStore());
    isSelfServeEnabled.mockReturnValue(true);
  });

  afterEach(() => {
    resetRateLimitStoreForTests();
  });

  it("blocks registration over IP limit without calling registerUser", async () => {
    registerUser.mockResolvedValue({
      ok: true,
      verificationRequired: true,
      email: "a@test.com",
      organizationId: "o1",
    });

    const body = {
      name: "A",
      email: "a@test.com",
      password: "password123",
      organizationName: "Org",
    };

    await burn(REGISTER_IP.limit, () =>
      registerPost(
        req("http://localhost/api/auth/register", {
          ...body,
          email: `u${Math.random()}@test.com`,
        }),
      ),
    );

    const blocked = await registerPost(
      req("http://localhost/api/auth/register", body),
    );
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
    // Last call was rate-limited — registerUser should not have been called for it.
    // Total successful burns used unique emails; blocked attempt must not register.
    const callsAfterBlock = registerUser.mock.calls.length;
    expect(callsAfterBlock).toBe(REGISTER_IP.limit);
  });

  it("throttles login without permanent lockout semantics", async () => {
    authenticateUser.mockResolvedValue({
      ok: false,
      status: 401,
      error: "Invalid email or password.",
    });

    const body = { email: "victim@test.com", password: "wrongpass" };
    await burn(LOGIN_EMAIL.limit, () =>
      loginPost(req("http://localhost/api/auth/login", body)),
    );
    const limited = await loginPost(
      req("http://localhost/api/auth/login", body),
    );
    expect(limited.status).toBe(429);
    const payload = await limited.json();
    expect(payload.error).toMatch(/too many requests/i);
    expect(payload.error).not.toMatch(/locked|disabled|not found/i);
  });

  it("forgot-password returns 429 before sending mail when limited", async () => {
    requestPasswordReset.mockResolvedValue({
      ok: true,
      message: "If an account exists for that email, we sent a password reset link.",
    });

    const body = { email: "same@test.com" };
    // Email limit is stricter (5) than IP (8) for single email.
    await burn(FORGOT_EMAIL.limit, () =>
      forgotPost(req("http://localhost/api/auth/forgot-password", body)),
    );
    const limited = await forgotPost(
      req("http://localhost/api/auth/forgot-password", body),
    );
    expect(limited.status).toBe(429);
    expect(requestPasswordReset.mock.calls.length).toBe(FORGOT_EMAIL.limit);
  });

  it("forgot-password 429 does not depend on account existence", async () => {
    requestPasswordReset.mockResolvedValue({
      ok: true,
      message: "If an account exists for that email, we sent a password reset link.",
    });
    const body = { email: "unknown-or-known@test.com" };
    for (let i = 0; i < FORGOT_EMAIL.limit + 1; i++) {
      await forgotPost(
        req("http://localhost/api/auth/forgot-password", body, "198.51.100.9"),
      );
    }
    // Same shape regardless — only status changes when limited.
    const again = await forgotPost(
      req("http://localhost/api/auth/forgot-password", body, "198.51.100.9"),
    );
    expect(again.status).toBe(429);
    const json = await again.json();
    expect(json).toEqual({
      error: "Too many requests. Please wait a moment and try again.",
    });
  });

  it("resend-verification is limited in addition to service cooldown", async () => {
    resendVerificationEmail.mockResolvedValue({
      ok: true,
      email: "p@test.com",
    });
    const body = { email: "p@test.com" };
    await burn(RESEND_EMAIL.limit, () =>
      resendPost(req("http://localhost/api/auth/resend-verification", body)),
    );
    const limited = await resendPost(
      req("http://localhost/api/auth/resend-verification", body),
    );
    expect(limited.status).toBe(429);
    expect(resendVerificationEmail.mock.calls.length).toBe(RESEND_EMAIL.limit);
  });

  it("reset-password IP limit does not weaken token handler when under limit", async () => {
    resetPasswordWithToken.mockResolvedValue({ ok: true, userId: "u1" });
    const res = await resetPost(
      req("http://localhost/api/auth/reset-password", {
        token: "a".repeat(32),
        password: "newpass123",
      }),
    );
    expect(res.status).toBe(200);
    expect(resetPasswordWithToken).toHaveBeenCalled();

    for (let i = 0; i < RESET_IP.limit; i++) {
      await resetPost(
        req("http://localhost/api/auth/reset-password", {
          token: "b".repeat(32),
          password: "newpass123",
        }),
      );
    }
    const limited = await resetPost(
      req("http://localhost/api/auth/reset-password", {
        token: "c".repeat(32),
        password: "newpass123",
      }),
    );
    expect(limited.status).toBe(429);
  });

  it("documents unused policy constants remain defined", () => {
    expect(LOGIN_IP.limit).toBeGreaterThan(0);
    expect(REGISTER_EMAIL.limit).toBeGreaterThan(0);
    expect(FORGOT_IP.limit).toBeGreaterThan(0);
    expect(RESEND_IP.limit).toBeGreaterThan(0);
  });
});
