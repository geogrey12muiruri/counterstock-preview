/**
 * Slice 3 — password recovery, reset, and authenticated password change.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  userFindUnique,
  userUpdate,
  transaction,
  authTokenFindUnique,
  authTokenUpdateMany,
  authTokenCreate,
} = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  transaction: vi.fn(),
  authTokenFindUnique: vi.fn(),
  authTokenUpdateMany: vi.fn(),
  authTokenCreate: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    user: { findUnique: userFindUnique, update: userUpdate },
    authToken: {
      findUnique: authTokenFindUnique,
      updateMany: authTokenUpdateMany,
      create: authTokenCreate,
    },
    $transaction: transaction,
  },
}));

vi.mock("bcryptjs", () => ({
  default: {
    hash: vi.fn(async (p: string) => `hashed:${p}`),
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
  changePasswordForUser,
  requestPasswordReset,
  resetPasswordWithToken,
} from "@/server/identity/auth-service";
import {
  generateRawAuthToken,
  hashAuthToken,
  PASSWORD_RESET_TTL_MS,
} from "@/server/identity/auth-token";

const GENERIC =
  "If an account exists for that email, we sent a password reset link.";

describe("requestPasswordReset enumeration safety", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendMock.mockResolvedValue({ ok: true });
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        authToken: {
          updateMany: authTokenUpdateMany,
          create: authTokenCreate,
        },
      }),
    );
    authTokenUpdateMany.mockResolvedValue({ count: 0 });
    authTokenCreate.mockResolvedValue({});
  });

  it("returns the same generic success for unknown email", async () => {
    userFindUnique.mockResolvedValue(null);
    const result = await requestPasswordReset({ email: "nobody@test.com" });
    expect(result).toEqual({ ok: true, message: GENERIC });
    expect(transaction).not.toHaveBeenCalled();
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("returns the same generic success for pending users without issuing tokens", async () => {
    userFindUnique.mockResolvedValue({
      id: "u1",
      email: "pending@test.com",
      name: "P",
      status: "pending_verification",
      passwordHash: "hash",
    });
    const result = await requestPasswordReset({ email: "pending@test.com" });
    expect(result).toEqual({ ok: true, message: GENERIC });
    expect(transaction).not.toHaveBeenCalled();
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("returns the same generic success for disabled users without issuing tokens", async () => {
    userFindUnique.mockResolvedValue({
      id: "u1",
      email: "disabled@test.com",
      name: "D",
      status: "disabled",
      passwordHash: "hash",
    });
    const result = await requestPasswordReset({ email: "disabled@test.com" });
    expect(result).toEqual({ ok: true, message: GENERIC });
    expect(transaction).not.toHaveBeenCalled();
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("issues PASSWORD_RESET and emails for active users", async () => {
    userFindUnique.mockResolvedValue({
      id: "u1",
      email: "active@test.com",
      name: "A",
      status: "active",
      passwordHash: "hash",
    });
    const result = await requestPasswordReset({ email: "active@test.com" });
    expect(result).toEqual({ ok: true, message: GENERIC });
    expect(authTokenCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "u1",
          type: "PASSWORD_RESET",
          tokenHash: expect.any(String),
          expiresAt: expect.any(Date),
        }),
      }),
    );
    const createCall = authTokenCreate.mock.calls[0];
    expect(createCall).toBeDefined();
    const created = createCall![0].data as {
      tokenHash: string;
      expiresAt: Date;
    };
    expect(created.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    const ttl = created.expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(PASSWORD_RESET_TTL_MS - 5_000);
    expect(ttl).toBeLessThanOrEqual(PASSWORD_RESET_TTL_MS);
    expect(sendMock).toHaveBeenCalledTimes(1);
    const sendArg = sendMock.mock.calls.at(0)?.at(0) as
      | { to: string; text: string }
      | undefined;
    expect(sendArg).toBeDefined();
    expect(sendArg!.to).toBe("active@test.com");
    expect(sendArg!.text).toMatch(/reset-password\?token=/);
    expect(sendArg!.text).not.toContain(created.tokenHash);
  });

  it("invalidates prior unconsumed reset tokens when issuing a new one", async () => {
    userFindUnique.mockResolvedValue({
      id: "u1",
      email: "active@test.com",
      name: "A",
      status: "active",
      passwordHash: "hash",
    });
    await requestPasswordReset({ email: "active@test.com" });
    expect(authTokenUpdateMany).toHaveBeenCalledWith({
      where: {
        userId: "u1",
        type: "PASSWORD_RESET",
        consumedAt: null,
      },
      data: { consumedAt: expect.any(Date) },
    });
  });
});

describe("auth token entropy helpers", () => {
  it("generates high-entropy raw tokens and stores only hashes", () => {
    const raw = generateRawAuthToken();
    expect(raw.length).toBeGreaterThanOrEqual(40);
    const hash = hashAuthToken(raw);
    expect(hash).toHaveLength(64);
    expect(hash).not.toBe(raw);
  });
});

describe("resetPasswordWithToken", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(bcrypt.hash).mockResolvedValue("hashed:newpass123" as never);
  });

  it("rejects unknown tokens", async () => {
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        authToken: {
          findUnique: async () => null,
          updateMany: authTokenUpdateMany,
        },
        user: { findUnique: userFindUnique, update: userUpdate },
      }),
    );
    const result = await resetPasswordWithToken({
      token: "a".repeat(32),
      password: "newpass123",
    });
    expect(result).toEqual({
      ok: false,
      status: 400,
      error: "Invalid or expired reset link.",
    });
  });

  it("rejects wrong token type", async () => {
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        authToken: {
          findUnique: async () => ({
            id: "t1",
            userId: "u1",
            type: "EMAIL_VERIFICATION",
            expiresAt: new Date(Date.now() + 60_000),
            consumedAt: null,
          }),
          updateMany: authTokenUpdateMany,
        },
        user: { findUnique: userFindUnique, update: userUpdate },
      }),
    );
    const result = await resetPasswordWithToken({
      token: "a".repeat(32),
      password: "newpass123",
    });
    expect(result.ok).toBe(false);
  });

  it("rejects expired tokens", async () => {
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        authToken: {
          findUnique: async () => ({
            id: "t1",
            userId: "u1",
            type: "PASSWORD_RESET",
            expiresAt: new Date(Date.now() - 1000),
            consumedAt: null,
          }),
          updateMany: authTokenUpdateMany,
        },
        user: { findUnique: userFindUnique, update: userUpdate },
      }),
    );
    const result = await resetPasswordWithToken({
      token: "a".repeat(32),
      password: "newpass123",
    });
    expect(result).toEqual({
      ok: false,
      status: 400,
      error: "This reset link has expired. Request a new one.",
    });
  });

  it("rejects already-consumed tokens", async () => {
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        authToken: {
          findUnique: async () => ({
            id: "t1",
            userId: "u1",
            type: "PASSWORD_RESET",
            expiresAt: new Date(Date.now() + 60_000),
            consumedAt: new Date(),
          }),
          updateMany: authTokenUpdateMany,
        },
        user: { findUnique: userFindUnique, update: userUpdate },
      }),
    );
    const result = await resetPasswordWithToken({
      token: "a".repeat(32),
      password: "newpass123",
    });
    expect(result.ok).toBe(false);
  });

  it("rejects pending users without activating them", async () => {
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        authToken: {
          findUnique: async () => ({
            id: "t1",
            userId: "u1",
            type: "PASSWORD_RESET",
            expiresAt: new Date(Date.now() + 60_000),
            consumedAt: null,
          }),
          updateMany: authTokenUpdateMany,
        },
        user: {
          findUnique: async () => ({
            id: "u1",
            status: "pending_verification",
          }),
          update: userUpdate,
        },
      }),
    );
    const result = await resetPasswordWithToken({
      token: "a".repeat(32),
      password: "newpass123",
    });
    expect(result).toEqual({
      ok: false,
      status: 400,
      error: "This account cannot reset its password.",
    });
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it("rejects disabled users without reactivating them", async () => {
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        authToken: {
          findUnique: async () => ({
            id: "t1",
            userId: "u1",
            type: "PASSWORD_RESET",
            expiresAt: new Date(Date.now() + 60_000),
            consumedAt: null,
          }),
          updateMany: authTokenUpdateMany,
        },
        user: {
          findUnique: async () => ({ id: "u1", status: "disabled" }),
          update: userUpdate,
        },
      }),
    );
    const result = await resetPasswordWithToken({
      token: "a".repeat(32),
      password: "newpass123",
    });
    expect(result.ok).toBe(false);
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it("updates password hash, consumes token, and bumps sessionVersion", async () => {
    authTokenUpdateMany.mockResolvedValue({ count: 1 });
    userUpdate.mockResolvedValue({});
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        authToken: {
          findUnique: async () => ({
            id: "t1",
            userId: "u1",
            type: "PASSWORD_RESET",
            expiresAt: new Date(Date.now() + 60_000),
            consumedAt: null,
          }),
          updateMany: authTokenUpdateMany,
        },
        user: {
          findUnique: async () => ({ id: "u1", status: "active" }),
          update: userUpdate,
        },
      }),
    );

    const result = await resetPasswordWithToken({
      token: "a".repeat(32),
      password: "newpass123",
    });
    expect(result).toEqual({ ok: true, userId: "u1" });
    expect(authTokenUpdateMany).toHaveBeenCalledWith({
      where: { id: "t1", consumedAt: null },
      data: { consumedAt: expect.any(Date) },
    });
    expect(userUpdate).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: {
        passwordHash: "hashed:newpass123",
        sessionVersion: { increment: 1 },
      },
    });
  });

  it("fails race-safe when concurrent consumer already consumed the token", async () => {
    authTokenUpdateMany.mockResolvedValue({ count: 0 });
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        authToken: {
          findUnique: async () => ({
            id: "t1",
            userId: "u1",
            type: "PASSWORD_RESET",
            expiresAt: new Date(Date.now() + 60_000),
            consumedAt: null,
          }),
          updateMany: authTokenUpdateMany,
        },
        user: {
          findUnique: async () => ({ id: "u1", status: "active" }),
          update: userUpdate,
        },
      }),
    );
    const result = await resetPasswordWithToken({
      token: "a".repeat(32),
      password: "newpass123",
    });
    expect(result.ok).toBe(false);
    expect(userUpdate).not.toHaveBeenCalled();
  });
});

describe("changePasswordForUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
    vi.mocked(bcrypt.hash).mockResolvedValue("hashed:newerpass1" as never);
  });

  it("requires an active user with a password", async () => {
    userFindUnique.mockResolvedValue(null);
    await expect(
      changePasswordForUser("u1", {
        currentPassword: "oldpass12",
        newPassword: "newerpass1",
      }),
    ).resolves.toEqual({ ok: false, status: 401, error: "Unauthorized." });
  });

  it("rejects incorrect current password", async () => {
    userFindUnique.mockResolvedValue({
      id: "u1",
      status: "active",
      passwordHash: "hash",
    });
    vi.mocked(bcrypt.compare).mockResolvedValue(false as never);
    await expect(
      changePasswordForUser("u1", {
        currentPassword: "wrongpass",
        newPassword: "newerpass1",
      }),
    ).resolves.toEqual({
      ok: false,
      status: 400,
      error: "Current password is incorrect.",
    });
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it("updates password and increments sessionVersion for the given userId only", async () => {
    userFindUnique.mockResolvedValue({
      id: "u1",
      status: "active",
      passwordHash: "hash",
    });
    userUpdate.mockResolvedValue({});
    const result = await changePasswordForUser("u1", {
      currentPassword: "oldpass12",
      newPassword: "newerpass1",
    });
    expect(result).toEqual({ ok: true, userId: "u1" });
    expect(userFindUnique).toHaveBeenCalledWith({
      where: { id: "u1" },
      select: expect.any(Object),
    });
    expect(userUpdate).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: {
        passwordHash: "hashed:newerpass1",
        sessionVersion: { increment: 1 },
      },
    });
  });
});
