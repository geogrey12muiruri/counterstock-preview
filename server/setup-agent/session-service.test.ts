import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  setupSessionFindFirst,
  setupSessionCreate,
  setupSessionUpdate,
  setupProposalUpdateMany,
  setupProposalFindFirst,
  setupActionLogFindMany,
  requireSetupAgentAccess,
} = vi.hoisted(() => ({
  setupSessionFindFirst: vi.fn(),
  setupSessionCreate: vi.fn(),
  setupSessionUpdate: vi.fn(),
  setupProposalUpdateMany: vi.fn(),
  setupProposalFindFirst: vi.fn(),
  setupActionLogFindMany: vi.fn(),
  requireSetupAgentAccess: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    setupSession: {
      findFirst: setupSessionFindFirst,
      create: setupSessionCreate,
      update: setupSessionUpdate,
    },
    setupProposal: {
      updateMany: setupProposalUpdateMany,
      findFirst: setupProposalFindFirst,
    },
    setupActionLog: {
      findMany: setupActionLogFindMany,
    },
  },
}));

vi.mock("@/server/setup-agent/access", () => ({
  requireSetupAgentAccess,
}));

import {
  cancelSetupSession,
  saveSetupRequirements,
  startOrGetSetupSession,
} from "@/server/setup-agent/session-service";

const actor = { id: "user_owner", role: "admin" };

describe("startOrGetSetupSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSetupAgentAccess.mockResolvedValue({
      ok: true,
      user: actor,
      organizationId: "org1",
      organizationRole: "OWNER",
      context: {},
    });
  });

  it("returns existing active session", async () => {
    setupSessionFindFirst.mockResolvedValue({
      id: "sess1",
      organizationId: "org1",
      status: "COLLECTING_REQUIREMENTS",
    });
    const result = await startOrGetSetupSession(actor);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.created).toBe(false);
      expect(result.session.id).toBe("sess1");
    }
    expect(setupSessionCreate).not.toHaveBeenCalled();
  });

  it("creates a session when none is active", async () => {
    setupSessionFindFirst.mockResolvedValue(null);
    setupSessionCreate.mockResolvedValue({
      id: "sess_new",
      organizationId: "org1",
      status: "COLLECTING_REQUIREMENTS",
    });
    const result = await startOrGetSetupSession(actor);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.created).toBe(true);
      expect(result.session.id).toBe("sess_new");
    }
  });

  it("rejects unauthorized actors", async () => {
    requireSetupAgentAccess.mockResolvedValue({
      ok: false,
      status: 403,
      error: "Forbidden",
    });
    const result = await startOrGetSetupSession(actor);
    expect(result).toEqual({
      ok: false,
      status: 403,
      error: "Forbidden",
    });
  });
});

describe("saveSetupRequirements", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSetupAgentAccess.mockResolvedValue({
      ok: true,
      user: actor,
      organizationId: "org1",
      organizationRole: "ADMIN",
      context: {},
    });
  });

  it("rejects duplicate store keys", async () => {
    const result = await saveSetupRequirements(actor, "sess1", {
      stores: [
        { key: "a", name: "A" },
        { key: "a", name: "B" },
      ],
      assignments: [],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(400);
  });

  it("rejects assignment to unknown store key", async () => {
    const result = await saveSetupRequirements(actor, "sess1", {
      stores: [{ key: "a", name: "A" }],
      assignments: [
        { email: "x@example.com", storeKey: "missing", memberRole: "operator" },
      ],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/unknown store key/i);
  });

  it("supersedes proposals when requirements change", async () => {
    setupSessionFindFirst.mockResolvedValue({
      id: "sess1",
      organizationId: "org1",
      status: "AWAITING_APPROVAL",
    });
    setupProposalUpdateMany.mockResolvedValue({ count: 1 });
    setupSessionUpdate.mockResolvedValue({
      id: "sess1",
      organizationId: "org1",
      status: "COLLECTING_REQUIREMENTS",
      requirementsJson: { stores: [{ key: "a", name: "A" }], assignments: [] },
    });

    const result = await saveSetupRequirements(actor, "sess1", {
      stores: [{ key: "a", name: "A" }],
      assignments: [],
    });
    expect(result.ok).toBe(true);
    expect(setupProposalUpdateMany).toHaveBeenCalled();
    expect(setupSessionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "COLLECTING_REQUIREMENTS",
          activeProposalId: null,
        }),
      }),
    );
  });

  it("blocks edits during EXECUTING", async () => {
    setupSessionFindFirst.mockResolvedValue({
      id: "sess1",
      organizationId: "org1",
      status: "EXECUTING",
    });
    const result = await saveSetupRequirements(actor, "sess1", {
      stores: [{ key: "a", name: "A" }],
      assignments: [],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(409);
  });
});

describe("cancelSetupSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSetupAgentAccess.mockResolvedValue({
      ok: true,
      user: actor,
      organizationId: "org1",
      organizationRole: "OWNER",
      context: {},
    });
  });

  it("cancels an eligible session", async () => {
    setupSessionFindFirst.mockResolvedValue({
      id: "sess1",
      organizationId: "org1",
      status: "COLLECTING_REQUIREMENTS",
    });
    setupSessionUpdate.mockResolvedValue({
      id: "sess1",
      status: "CANCELLED",
    });
    const result = await cancelSetupSession(actor, "sess1");
    expect(result.ok).toBe(true);
  });

  it("rejects cancel while executing", async () => {
    setupSessionFindFirst.mockResolvedValue({
      id: "sess1",
      organizationId: "org1",
      status: "EXECUTING",
    });
    const result = await cancelSetupSession(actor, "sess1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(409);
  });
});
