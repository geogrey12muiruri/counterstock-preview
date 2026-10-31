/**
 * Slice 6 — Google ID token claim validation behavior (mocked jose).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const jwtVerify = vi.fn();

vi.mock("jose", () => ({
  createRemoteJWKSet: vi.fn(() => ({})),
  jwtVerify: (...args: unknown[]) => jwtVerify(...args),
}));

import { verifyGoogleIdToken } from "@/server/identity/oauth/google";
import { safeInternalPath } from "@/lib/auth/safe-next-path";

describe("verifyGoogleIdToken", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("accepts valid claims with matching nonce", async () => {
    jwtVerify.mockResolvedValue({
      payload: {
        sub: "sub-1",
        email: "Ada@Example.com",
        email_verified: true,
        name: "Ada",
        nonce: "n1",
      },
    });

    const claims = await verifyGoogleIdToken({
      idToken: "token",
      clientId: "client",
      nonce: "n1",
    });

    expect(claims).toEqual({
      sub: "sub-1",
      email: "ada@example.com",
      emailVerified: true,
      name: "Ada",
      picture: null,
    });
  });

  it("rejects mismatched nonce", async () => {
    jwtVerify.mockResolvedValue({
      payload: {
        sub: "sub-1",
        email: "a@b.com",
        email_verified: true,
        nonce: "other",
      },
    });

    expect(
      await verifyGoogleIdToken({
        idToken: "token",
        clientId: "client",
        nonce: "n1",
      }),
    ).toBeNull();
  });

  it("rejects missing subject", async () => {
    jwtVerify.mockResolvedValue({
      payload: { email: "a@b.com", email_verified: true, nonce: "n1" },
    });
    expect(
      await verifyGoogleIdToken({
        idToken: "token",
        clientId: "client",
        nonce: "n1",
      }),
    ).toBeNull();
  });

  it("rejects cryptographic / issuer failures", async () => {
    jwtVerify.mockRejectedValue(new Error("bad sig"));
    expect(
      await verifyGoogleIdToken({
        idToken: "token",
        clientId: "client",
        nonce: "n1",
      }),
    ).toBeNull();
  });
});

describe("OAuth return path open-redirect guard", () => {
  it("rejects external and protocol-relative URLs", () => {
    expect(safeInternalPath("https://attacker.example")).toBeNull();
    expect(safeInternalPath("//attacker.example")).toBeNull();
    expect(safeInternalPath("/workspace")).toBe("/workspace");
  });
});
