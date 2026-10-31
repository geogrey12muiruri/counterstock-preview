/**
 * Slice 1 — email verification, login lifecycle, token security.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  userFindUnique,
  userUpdate,
  transaction,
  authTokenFindUnique,
  authTokenUpdateMany,
  authTokenFindFirst,
  authTokenCreate,
  orgMemberFindMany,
  orgUpdateMany,
} = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  transaction: vi.fn(),
  authTokenFindUnique: vi.fn(),
  authTokenUpdateMany: vi.fn(),
  authTokenFindFirst: vi.fn(),
  authTokenCreate: vi.fn(),
  orgMemberFindMany: vi.fn(),
  orgUpdateMany: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    user: { findUnique: userFindUnique, update: userUpdate },
    authToken: {
      findUnique: authTokenFindUnique,
      updateMany: authTokenUpdateMany,
      findFirst: authTokenFindFirst,
      create: authTokenCreate,
    },
    organizationMember: { findMany: orgMemberFindMany },
    organization: { updateMany: orgUpdateMany },
    $transaction: transaction,
  },
}));

vi.mock("bcryptjs", () => ({
  default: {
    hash: vi.fn(),
    compare: vi.fn(async () => true),
  },
}));

const sendMock = vi.fn(async () => ({ ok: true as const }));
vi.mock("@/server/email", async () => {
  const actual = await vi.importActual<typeof import("@/server/email")>(
    "@/server/email",
  );
  return {
    ...actual,
    getEmailSender: () => ({ send: sendMock }),
  };
});

import bcrypt from "bcryptjs";
import {
  authenticateUser,
  resendVerificationEmail,
  verifyEmailWithToken,
} from "@/server/identity/auth-service";
import { hashAuthToken } from "@/server/identity/auth-token";

describe("authenticateUser lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
  });

  it("allows active users", async () => {
    userFindUnique.mockResolvedValue({
      id: "u1",
      email: "a@test.com",
      name: "A",
      role: "user",
      image: null,
      passwordHash: "hash",
      status: "active",
    });
    const result = await authenticateUser({
      email: "a@test.com",
      password: "password123",
    });
    expect(result.ok).toBe(true);
  });

  it("blocks pending verification without issuing success", async () => {
    userFindUnique.mockResolvedValue({
      id: "u1",
      email: "a@test.com",
      name: "A",
      role: "user",
      image: null,
      passwordHash: "hash",
      status: "pending_verification",
    });
    const result = await authenticateUser({
      email: "a@test.com",
      password: "password123",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
      if (result.status === 403) {
        expect(result.code).toBe("EMAIL_VERIFICATION_REQUIRED");
      }
    }
  });

  it("rejects disabled with generic 401", async () => {
    userFindUnique.mockResolvedValue({
      id: "u1",
      email: "a@test.com",
      name: "A",
      role: "user",
      image: null,
      passwordHash: "hash",
      status: "disabled",
    });
    const result = await authenticateUser({
      email: "a@test.com",
      password: "password123",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(401);
      expect(result.error).toBe("Invalid email or password.");
    }
  });
});

describe("verifyEmailWithToken", () => {
  const raw = "a".repeat(43);
  const tokenHash = hashAuthToken(raw);

  beforeEach(() => {
    vi.clearAllMocks();
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const tx = {
        authToken: {
          findUnique: authTokenFindUnique,
          updateMany: authTokenUpdateMany,
        },
        user: { findUnique: userFindUnique, update: userUpdate },
        organizationMember: { findMany: orgMemberFindMany },
        organization: { updateMany: orgUpdateMany },
      };
      return fn(tx);
    });
  });

  it("activates user and pending org, consumes token", async () => {
    authTokenFindUnique.mockResolvedValue({
      id: "tok1",
      userId: "u1",
      type: "EMAIL_VERIFICATION",
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: null,
    });
    authTokenUpdateMany.mockResolvedValue({ count: 1 });
    userFindUnique.mockResolvedValue({
      id: "u1",
      email: "a@test.com",
      name: "A",
      role: "user",
      image: null,
      status: "pending_verification",
    });
    userUpdate.mockResolvedValue({});
    orgMemberFindMany.mockResolvedValue([{ organizationId: "org1" }]);
    orgUpdateMany.mockResolvedValue({ count: 1 });

    const result = await verifyEmailWithToken(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.organizationId).toBe("org1");
    expect(authTokenFindUnique).toHaveBeenCalledWith({
      where: { tokenHash },
      select: expect.any(Object),
    });
    expect(authTokenUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "tok1", consumedAt: null },
      }),
    );
    expect(userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "active",
          emailVerifiedAt: expect.any(Date),
        }),
      }),
    );
    expect(orgUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: "pending" }),
        data: { status: "active" },
      }),
    );
  });

  it("rejects consumed tokens", async () => {
    authTokenFindUnique.mockResolvedValue({
      id: "tok1",
      userId: "u1",
      type: "EMAIL_VERIFICATION",
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: new Date(),
    });
    const result = await verifyEmailWithToken(raw);
    expect(result.ok).toBe(false);
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it("rejects expired tokens", async () => {
    authTokenFindUnique.mockResolvedValue({
      id: "tok1",
      userId: "u1",
      type: "EMAIL_VERIFICATION",
      expiresAt: new Date(Date.now() - 1000),
      consumedAt: null,
    });
    const result = await verifyEmailWithToken(raw);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/expired/i);
    }
  });

  it("rejects invalid / short tokens", async () => {
    const result = await verifyEmailWithToken("short");
    expect(result.ok).toBe(false);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("is race-safe when consume update affects 0 rows", async () => {
    authTokenFindUnique.mockResolvedValue({
      id: "tok1",
      userId: "u1",
      type: "EMAIL_VERIFICATION",
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: null,
    });
    authTokenUpdateMany.mockResolvedValue({ count: 0 });
    const result = await verifyEmailWithToken(raw);
    expect(result.ok).toBe(false);
    expect(userUpdate).not.toHaveBeenCalled();
  });
});

describe("resendVerificationEmail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendMock.mockResolvedValue({ ok: true });
  });

  it("issues a new token for pending users", async () => {
    userFindUnique.mockResolvedValue({
      id: "u1",
      email: "a@test.com",
      name: "A",
      status: "pending_verification",
    });
    authTokenFindFirst.mockResolvedValue(null);
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const tx = {
        authToken: {
          updateMany: authTokenUpdateMany,
          create: authTokenCreate,
        },
      };
      authTokenUpdateMany.mockResolvedValue({ count: 1 });
      authTokenCreate.mockResolvedValue({ id: "tok2" });
      return fn(tx);
    });

    const result = await resendVerificationEmail("a@test.com");
    expect(result.ok).toBe(true);
    expect(sendMock).toHaveBeenCalled();
  });

  it("enforces resend cooldown", async () => {
    userFindUnique.mockResolvedValue({
      id: "u1",
      email: "a@test.com",
      name: "A",
      status: "pending_verification",
    });
    authTokenFindFirst.mockResolvedValue({
      createdAt: new Date(),
    });
    const result = await resendVerificationEmail("a@test.com");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(429);
  });
});

describe("auth-token hashing", () => {
  it("never treats raw token as the stored hash", () => {
    const raw = "raw-token-value-xxxxxxxxxxxxxxxxxxxxx";
    expect(hashAuthToken(raw)).not.toBe(raw);
    expect(hashAuthToken(raw)).toHaveLength(64);
  });
});
