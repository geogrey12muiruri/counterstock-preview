import { beforeEach, describe, expect, it, vi } from "vitest";

const { resolveOrganizationContext, getCurrentOrganizationIdHint } = vi.hoisted(
  () => ({
    resolveOrganizationContext: vi.fn(),
    getCurrentOrganizationIdHint: vi.fn(),
  }),
);

vi.mock("@/server/tenancy/organization-context", () => ({
  resolveOrganizationContext,
  getCurrentOrganizationIdHint,
}));

import { requireSetupAgentAccess } from "@/server/setup-agent/access";

describe("requireSetupAgentAccess", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCurrentOrganizationIdHint.mockResolvedValue("org1");
  });

  it("rejects unauthenticated users", async () => {
    const result = await requireSetupAgentAccess(null);
    expect(result).toEqual({
      ok: false,
      status: 401,
      error: "Unauthorized",
    });
  });

  it("rejects operators", async () => {
    resolveOrganizationContext.mockResolvedValue({
      ok: true,
      context: {
        organizationId: "org1",
        organizationRole: "OPERATOR",
      },
    });
    const result = await requireSetupAgentAccess({ id: "u1" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
  });

  it("allows owners", async () => {
    resolveOrganizationContext.mockResolvedValue({
      ok: true,
      context: {
        organizationId: "org1",
        organizationRole: "OWNER",
      },
    });
    const result = await requireSetupAgentAccess({ id: "u1" }, "org1");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.organizationId).toBe("org1");
  });

  it("rejects cross-org hint that fails membership", async () => {
    resolveOrganizationContext.mockResolvedValue({
      ok: false,
      error: { code: "FORBIDDEN_ORG" },
    });
    const result = await requireSetupAgentAccess({ id: "u1" }, "org_other");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
  });
});
