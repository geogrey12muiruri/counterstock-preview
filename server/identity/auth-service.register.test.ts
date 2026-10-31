/**
 * Slice 1 — Self-serve signup + lifecycle (pending verification).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  userFindUnique,
  transaction,
  createUser,
  createOrganization,
  authTokenCreate,
  authTokenUpdateMany,
} = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  transaction: vi.fn(),
  createUser: vi.fn(),
  createOrganization: vi.fn(),
  authTokenCreate: vi.fn(),
  authTokenUpdateMany: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    user: { findUnique: userFindUnique },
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

vi.mock("bcryptjs", () => ({
  default: {
    hash: vi.fn(async () => "hashed"),
    compare: vi.fn(),
  },
}));

const sendMock = vi.fn(
  async (): Promise<{ ok: true } | { ok: false; error: string }> => ({
    ok: true,
  }),
);
vi.mock("@/server/email", async () => {
  const actual = await vi.importActual<typeof import("@/server/email")>(
    "@/server/email",
  );
  return {
    ...actual,
    getEmailSender: () => ({ send: sendMock }),
  };
});

import { registerUser } from "@/server/identity/auth-service";
import { isSelfServeEnabled } from "@/lib/onboarding/self-serve";

const input = {
  name: "Ada Lovelace",
  organizationName: "Analytical Engines",
  email: "ada@engines.test",
  password: "password123",
};

describe("registerUser self-serve signup (Slice 1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isSelfServeEnabled).mockReturnValue(true);
    userFindUnique.mockResolvedValue(null);
    sendMock.mockResolvedValue({ ok: true });
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const tx = {
        user: { create: createUser },
        organization: { create: createOrganization },
        authToken: {
          create: authTokenCreate,
          updateMany: authTokenUpdateMany,
        },
      };
      createUser.mockResolvedValue({
        id: "u1",
        email: "ada@engines.test",
        name: "Ada Lovelace",
        platformRole: null,
      });
      createOrganization.mockResolvedValue({ id: "org1" });
      authTokenUpdateMany.mockResolvedValue({ count: 0 });
      authTokenCreate.mockResolvedValue({ id: "tok1" });
      return fn(tx);
    });
  });

  it("creates pending User + pending Org + OWNER + Free Sub + hashed token", async () => {
    const result = await registerUser(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.verificationRequired).toBe(true);
    expect(result.email).toBe("ada@engines.test");
    expect(result.organizationId).toBe("org1");

    expect(createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: "ada@engines.test",
          role: "user",
          platformRole: null,
          plan: "free",
          passwordHash: "hashed",
          status: "pending_verification",
          emailVerifiedAt: null,
        }),
      }),
    );
    expect(createOrganization).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: "Analytical Engines",
          status: "pending",
          members: {
            create: {
              userId: "u1",
              role: "OWNER",
              status: "active",
            },
          },
          subscription: {
            create: {
              plan: "free",
              status: "active",
            },
          },
        }),
      }),
    );
    expect(authTokenCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "u1",
          type: "EMAIL_VERIFICATION",
          tokenHash: expect.any(String),
          expiresAt: expect.any(Date),
        }),
      }),
    );
    const createCall = authTokenCreate.mock.calls[0]?.[0] as
      | { data: { tokenHash: string } }
      | undefined;
    expect(createCall?.data.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(sendMock).toHaveBeenCalled();
  });

  it("does not create a Store", async () => {
    await registerUser(input);
    const orgCall = createOrganization.mock.calls[0]?.[0] as
      | { data: Record<string, unknown> }
      | undefined;
    expect(orgCall?.data.stores).toBeUndefined();
  });

  it("still succeeds when email delivery fails (resend path)", async () => {
    sendMock.mockResolvedValue({ ok: false, error: "fail" });
    const result = await registerUser(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.emailDeliveryFailed).toBe(true);
  });

  it("rejects when self-serve is disabled", async () => {
    vi.mocked(isSelfServeEnabled).mockReturnValue(false);
    const result = await registerUser(input);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
    }
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects duplicate email without creating an organization", async () => {
    userFindUnique.mockResolvedValue({ id: "existing" });
    const result = await registerUser(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(409);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("never assigns a platform role", async () => {
    await registerUser(input);
    expect(createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ platformRole: null }),
      }),
    );
  });

  it("rolls back when organization create fails", async () => {
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      try {
        const tx = {
          user: { create: createUser },
          organization: { create: createOrganization },
          authToken: {
            create: authTokenCreate,
            updateMany: authTokenUpdateMany,
          },
        };
        createUser.mockResolvedValue({
          id: "u1",
          email: "ada@engines.test",
          name: "Ada Lovelace",
          platformRole: null,
        });
        createOrganization.mockRejectedValue(new Error("org fail"));
        return await fn(tx);
      } catch (e) {
        throw e;
      }
    });

    const result = await registerUser(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(500);
  });
});
