/**
 * Slice 6 — Google identity resolution: login, signup, collision, link, lifecycle.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  identityFindUnique,
  identityCreate,
  identityUpdate,
  userFindUnique,
  userCreate,
  organizationCreate,
  transaction,
} = vi.hoisted(() => ({
  identityFindUnique: vi.fn(),
  identityCreate: vi.fn(),
  identityUpdate: vi.fn(),
  userFindUnique: vi.fn(),
  userCreate: vi.fn(),
  organizationCreate: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    userIdentity: {
      findUnique: identityFindUnique,
      create: identityCreate,
      update: identityUpdate,
    },
    user: { findUnique: userFindUnique, create: userCreate },
    organization: { create: organizationCreate },
    $transaction: transaction,
  },
}));

vi.mock("@/lib/onboarding/self-serve", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/onboarding/self-serve")
  >("@/lib/onboarding/self-serve");
  return {
    ...actual,
    isSelfServeEnabled: vi.fn(() => true),
  };
});

import { resolveGoogleOAuthLogin } from "@/server/identity/oauth/resolve-identity";
import { isSelfServeEnabled } from "@/lib/onboarding/self-serve";
import type { GoogleIdClaims } from "@/server/identity/oauth/google";

const verifiedClaims = (overrides: Partial<GoogleIdClaims> = {}): GoogleIdClaims => ({
  sub: "google-sub-1",
  email: "ada@engines.test",
  emailVerified: true,
  name: "Ada Lovelace",
  picture: null,
  ...overrides,
});

describe("resolveGoogleOAuthLogin (Slice 6)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isSelfServeEnabled).mockReturnValue(true);
    identityUpdate.mockResolvedValue({});
  });

  it("logs in an existing linked ACTIVE user without creating an org", async () => {
    identityFindUnique.mockResolvedValue({
      userId: "u1",
      user: {
        id: "u1",
        email: "ada@engines.test",
        name: "Ada",
        role: "user",
        image: null,
        status: "active",
      },
    });

    const result = await resolveGoogleOAuthLogin({
      claims: verifiedClaims(),
      mode: "login",
      sessionUserId: null,
      returnPath: null,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.user.id).toBe("u1");
    }
    expect(userCreate).not.toHaveBeenCalled();
    expect(organizationCreate).not.toHaveBeenCalled();
  });

  it("does not issue a path for DISABLED linked users", async () => {
    identityFindUnique.mockResolvedValue({
      userId: "u1",
      user: {
        id: "u1",
        email: "ada@engines.test",
        name: "Ada",
        role: "user",
        image: null,
        status: "disabled",
      },
    });

    const result = await resolveGoogleOAuthLogin({
      claims: verifiedClaims(),
      mode: "login",
      sessionUserId: null,
      returnPath: null,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("oauth_disabled");
  });

  it("does not silently merge when email matches an existing password account", async () => {
    identityFindUnique.mockResolvedValue(null);
    userFindUnique.mockResolvedValue({ id: "u-existing", status: "active" });

    const result = await resolveGoogleOAuthLogin({
      claims: verifiedClaims(),
      mode: "login",
      sessionUserId: null,
      returnPath: null,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      // Same code as self-serve-off / unknown — must not use link_required.
      expect(result.code).toBe("oauth_unavailable");
      expect(result.redirectTo).toContain("oauth=unavailable");
      expect(result.redirectTo).not.toContain("link_required");
    }
    expect(identityCreate).not.toHaveBeenCalled();
  });

  it("does not create accounts when SELF_SERVE is off", async () => {
    vi.mocked(isSelfServeEnabled).mockReturnValue(false);
    identityFindUnique.mockResolvedValue(null);
    userFindUnique.mockResolvedValue(null);

    const result = await resolveGoogleOAuthLogin({
      claims: verifiedClaims(),
      mode: "login",
      sessionUserId: null,
      returnPath: null,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("oauth_unavailable");
  });

  it("creates ACTIVE user + org + identity when self-serve and verified email", async () => {
    identityFindUnique.mockResolvedValue(null);
    userFindUnique.mockResolvedValue(null);
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const tx = {
        user: { create: userCreate },
        organization: { create: organizationCreate },
        userIdentity: { create: identityCreate },
      };
      userCreate.mockResolvedValue({
        id: "u-new",
        email: "ada@engines.test",
        name: "Ada Lovelace",
        role: "user",
        image: null,
        platformRole: null,
      });
      organizationCreate.mockResolvedValue({ id: "org-new" });
      identityCreate.mockResolvedValue({ id: "id-new" });
      return fn(tx);
    });

    const result = await resolveGoogleOAuthLogin({
      claims: verifiedClaims(),
      mode: "login",
      sessionUserId: null,
      returnPath: null,
    });

    expect(result.ok).toBe(true);
    expect(userCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        status: "active",
        emailVerifiedAt: expect.any(Date),
        passwordHash: null,
        platformRole: null,
        email: "ada@engines.test",
      }),
      select: expect.any(Object),
    });
    expect(organizationCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        status: "active",
        members: {
          create: expect.objectContaining({ role: "OWNER" }),
        },
        subscription: {
          create: expect.objectContaining({ plan: "free" }),
        },
      }),
    });
    expect(identityCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        provider: "google",
        providerAccountId: "google-sub-1",
        providerEmailVerified: true,
      }),
    });
  });

  it("rejects unverified provider email for new identity signup", async () => {
    identityFindUnique.mockResolvedValue(null);

    const result = await resolveGoogleOAuthLogin({
      claims: verifiedClaims({ emailVerified: false }),
      mode: "login",
      sessionUserId: null,
      returnPath: null,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("oauth_unverified_email");
  });

  it("explicit link attaches identity to the signed-in user", async () => {
    identityFindUnique.mockResolvedValue(null);
    userFindUnique.mockResolvedValue({
      id: "u1",
      email: "ada@engines.test",
      name: "Ada",
      role: "user",
      image: null,
      status: "active",
    });
    identityCreate.mockResolvedValue({ id: "id1" });

    const result = await resolveGoogleOAuthLogin({
      claims: verifiedClaims(),
      mode: "link",
      sessionUserId: "u1",
      returnPath: "/workspace/account",
    });

    expect(result.ok).toBe(true);
    expect(identityCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "u1",
        providerAccountId: "google-sub-1",
      }),
    });
  });

  it("rejects linking an identity already owned by another user", async () => {
    userFindUnique.mockResolvedValue({
      id: "u1",
      email: "ada@engines.test",
      name: "Ada",
      role: "user",
      image: null,
      status: "active",
    });
    identityFindUnique.mockResolvedValue({ userId: "u-other" });

    const result = await resolveGoogleOAuthLogin({
      claims: verifiedClaims(),
      mode: "link",
      sessionUserId: "u1",
      returnPath: "/workspace/account",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("oauth_link_conflict");
    expect(identityCreate).not.toHaveBeenCalled();
  });

  it("does not activate pending accounts via email collision", async () => {
    identityFindUnique.mockResolvedValue(null);
    userFindUnique.mockResolvedValue({
      id: "u-pending",
      status: "pending_verification",
    });

    const result = await resolveGoogleOAuthLogin({
      claims: verifiedClaims(),
      mode: "login",
      sessionUserId: null,
      returnPath: null,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("oauth_unavailable");
      expect(result.redirectTo).not.toContain("link_required");
    }
  });

  it("email collision and self-serve-off share the same unauthenticated response shape", async () => {
    identityFindUnique.mockResolvedValue(null);
    userFindUnique.mockResolvedValue({ id: "u-existing", status: "active" });
    const collision = await resolveGoogleOAuthLogin({
      claims: verifiedClaims(),
      mode: "login",
      sessionUserId: null,
      returnPath: null,
    });

    vi.mocked(isSelfServeEnabled).mockReturnValue(false);
    userFindUnique.mockResolvedValue(null);
    const gated = await resolveGoogleOAuthLogin({
      claims: verifiedClaims({ sub: "other-sub", email: "new@engines.test" }),
      mode: "login",
      sessionUserId: null,
      returnPath: null,
    });

    expect(collision.ok).toBe(false);
    expect(gated.ok).toBe(false);
    if (!collision.ok && !gated.ok) {
      expect(collision.code).toBe(gated.code);
      expect(collision.code).toBe("oauth_unavailable");
    }
  });
});
