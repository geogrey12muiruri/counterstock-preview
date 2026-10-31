/**
 * Slice 6 — OAuth state CSRF / single-use.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  oAuthStateCreate,
  oAuthStateFindUnique,
  oAuthStateUpdateMany,
  transaction,
} = vi.hoisted(() => ({
  oAuthStateCreate: vi.fn(),
  oAuthStateFindUnique: vi.fn(),
  oAuthStateUpdateMany: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    oAuthState: {
      create: oAuthStateCreate,
      findUnique: oAuthStateFindUnique,
      updateMany: oAuthStateUpdateMany,
    },
    $transaction: transaction,
  },
}));

import {
  createOAuthState,
  consumeOAuthState,
} from "@/server/identity/oauth/state";
import { hashOAuthState } from "@/server/identity/oauth/crypto";

describe("OAuth state (Slice 6)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    oAuthStateCreate.mockResolvedValue({ id: "s1" });
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const tx = {
        oAuthState: {
          findUnique: oAuthStateFindUnique,
          updateMany: oAuthStateUpdateMany,
        },
      };
      return fn(tx);
    });
  });

  it("creates state with PKCE verifier and hashed storage", async () => {
    const created = await createOAuthState({ mode: "login" });
    expect(created.rawState).toContain(".");
    expect(created.codeVerifier.length).toBeGreaterThan(20);
    expect(created.codeChallenge.length).toBeGreaterThan(20);
    expect(created.nonce).toBe(created.rawState.split(".")[1]);
    expect(oAuthStateCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        stateHash: hashOAuthState(created.rawState),
        mode: "login",
        codeVerifier: created.codeVerifier,
      }),
    });
  });

  it("rejects missing state", async () => {
    expect(await consumeOAuthState("")).toBeNull();
  });

  it("rejects incorrect / unknown state", async () => {
    oAuthStateFindUnique.mockResolvedValue(null);
    expect(await consumeOAuthState("unknown.nonce")).toBeNull();
  });

  it("accepts valid state once and rejects replay", async () => {
    const created = await createOAuthState({ mode: "login", returnPath: "/workspace" });
    oAuthStateFindUnique.mockResolvedValue({
      id: "s1",
      codeVerifier: created.codeVerifier,
      mode: "login",
      userId: null,
      returnPath: "/workspace",
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: null,
    });
    oAuthStateUpdateMany.mockResolvedValue({ count: 1 });

    const first = await consumeOAuthState(created.rawState);
    expect(first).toMatchObject({
      mode: "login",
      codeVerifier: created.codeVerifier,
      nonce: created.nonce,
      returnPath: "/workspace",
    });

    oAuthStateFindUnique.mockResolvedValue({
      id: "s1",
      codeVerifier: created.codeVerifier,
      mode: "login",
      userId: null,
      returnPath: "/workspace",
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: new Date(),
    });
    expect(await consumeOAuthState(created.rawState)).toBeNull();
  });

  it("rejects expired state", async () => {
    oAuthStateFindUnique.mockResolvedValue({
      id: "s1",
      codeVerifier: "v",
      mode: "login",
      userId: null,
      returnPath: null,
      expiresAt: new Date(Date.now() - 1000),
      consumedAt: null,
    });
    expect(await consumeOAuthState("abc.nonce")).toBeNull();
  });
});
