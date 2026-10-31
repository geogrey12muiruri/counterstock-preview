/**
 * Slice 6 — OAuth tenant isolation: new OAuth user cannot see legacy orgs.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  identityFindUnique,
  userFindUnique,
  userCreate,
  organizationCreate,
  identityCreate,
  transaction,
  organizationMemberFindMany,
} = vi.hoisted(() => ({
  identityFindUnique: vi.fn(),
  userFindUnique: vi.fn(),
  userCreate: vi.fn(),
  organizationCreate: vi.fn(),
  identityCreate: vi.fn(),
  transaction: vi.fn(),
  organizationMemberFindMany: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    userIdentity: {
      findUnique: identityFindUnique,
      create: identityCreate,
    },
    user: { findUnique: userFindUnique, create: userCreate },
    organization: { create: organizationCreate },
    organizationMember: { findMany: organizationMemberFindMany },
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

describe("OAuth tenant isolation (Slice 6)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates only the new user's organization — not legacy/demo orgs", async () => {
    identityFindUnique.mockResolvedValue(null);
    userFindUnique.mockResolvedValue(null);

    let createdOrgName: string | undefined;
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const tx = {
        user: { create: userCreate },
        organization: {
          create: async (args: {
            data: { name: string; members: { create: { userId: string } } };
          }) => {
            createdOrgName = args.data.name;
            expect(args.data.members.create.userId).toBe("u-oauth-a");
            return organizationCreate(args);
          },
        },
        userIdentity: { create: identityCreate },
      };
      userCreate.mockResolvedValue({
        id: "u-oauth-a",
        email: "a@oauth.test",
        name: "OAuth A",
        role: "user",
        image: null,
        platformRole: null,
      });
      organizationCreate.mockResolvedValue({ id: "org-a" });
      identityCreate.mockResolvedValue({ id: "id-a" });
      return fn(tx);
    });

    const result = await resolveGoogleOAuthLogin({
      claims: {
        sub: "sub-a",
        email: "a@oauth.test",
        emailVerified: true,
        name: "OAuth A",
        picture: null,
      },
      mode: "login",
      sessionUserId: null,
      returnPath: null,
    });

    expect(result.ok).toBe(true);
    expect(createdOrgName).toContain("OAuth A");
    expect(createdOrgName).not.toMatch(/legacy|demo/i);
    // No lookup of other organizations during signup.
    expect(organizationMemberFindMany).not.toHaveBeenCalled();
  });
});
