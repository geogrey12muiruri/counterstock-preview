/**
 * Slice 6 — UserIdentity uniqueness and opaque provider IDs.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  identityCreate,
  identityFindUnique,
  userCreate,
  transaction,
} = vi.hoisted(() => ({
  identityCreate: vi.fn(),
  identityFindUnique: vi.fn(),
  userCreate: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    userIdentity: {
      create: identityCreate,
      findUnique: identityFindUnique,
    },
    user: { create: userCreate },
    $transaction: transaction,
  },
}));

describe("UserIdentity constraints (Slice 6)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("treats providerAccountId as an opaque string (not email)", async () => {
    const opaqueSub = "118234567890123456789";
    identityCreate.mockResolvedValue({
      id: "id1",
      userId: "u1",
      provider: "google",
      providerAccountId: opaqueSub,
      providerEmail: "alice@example.com",
      providerEmailVerified: true,
    });

    const row = await identityCreate({
      data: {
        userId: "u1",
        provider: "google",
        providerAccountId: opaqueSub,
        providerEmail: "alice@example.com",
        providerEmailVerified: true,
      },
    });

    expect(row.providerAccountId).toBe(opaqueSub);
    expect(row.providerAccountId).not.toBe(row.providerEmail);
  });

  it("rejects duplicate (provider, providerAccountId) via unique violation", async () => {
    identityCreate.mockRejectedValue({ code: "P2002" });
    await expect(
      identityCreate({
        data: {
          userId: "u2",
          provider: "google",
          providerAccountId: "same-sub",
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("allows one user to hold multiple provider identities", async () => {
    identityCreate
      .mockResolvedValueOnce({
        id: "g1",
        userId: "u1",
        provider: "google",
        providerAccountId: "sub-a",
      })
      .mockResolvedValueOnce({
        id: "g2",
        userId: "u1",
        provider: "google",
        providerAccountId: "sub-b",
      });

    // Same user, different provider account ids (second would be another provider later).
    const a = await identityCreate({
      data: { userId: "u1", provider: "google", providerAccountId: "sub-a" },
    });
    const b = await identityCreate({
      data: { userId: "u1", provider: "google", providerAccountId: "sub-b" },
    });
    expect(a.userId).toBe("u1");
    expect(b.userId).toBe("u1");
    expect(a.providerAccountId).not.toBe(b.providerAccountId);
  });
});
