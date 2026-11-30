import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  requireSetupAgentAccess,
  setupSessionFindFirst,
  setupSessionUpdate,
  setupProposalFindFirst,
  setupProposalUpdateMany,
  setupProposalCreate,
  setupProposalUpdate,
  organizationFindUnique,
  storeFindMany,
  organizationMemberFindMany,
  userFindUnique,
  getOrganizationBilling,
} = vi.hoisted(() => ({
  requireSetupAgentAccess: vi.fn(),
  setupSessionFindFirst: vi.fn(),
  setupSessionUpdate: vi.fn(),
  setupProposalFindFirst: vi.fn(),
  setupProposalUpdateMany: vi.fn(),
  setupProposalCreate: vi.fn(),
  setupProposalUpdate: vi.fn(),
  organizationFindUnique: vi.fn(),
  storeFindMany: vi.fn(),
  organizationMemberFindMany: vi.fn(),
  userFindUnique: vi.fn(),
  getOrganizationBilling: vi.fn(),
}));

vi.mock("@/server/setup-agent/access", () => ({
  requireSetupAgentAccess,
}));

vi.mock("@/server/billing/entitlements", () => ({
  getOrganizationBilling,
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    setupSession: {
      findFirst: setupSessionFindFirst,
      update: setupSessionUpdate,
    },
    setupProposal: {
      findFirst: setupProposalFindFirst,
      updateMany: setupProposalUpdateMany,
      create: setupProposalCreate,
      update: setupProposalUpdate,
    },
    organization: { findUnique: organizationFindUnique },
    store: { findMany: storeFindMany },
    organizationMember: { findMany: organizationMemberFindMany },
    user: { findUnique: userFindUnique },
  },
}));

import {
  approveSetupProposal,
  generateSetupProposal,
} from "@/server/setup-agent/proposal-service";

const actor = { id: "owner1" };

describe("generateSetupProposal entitlements", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireSetupAgentAccess.mockResolvedValue({
      ok: true,
      user: actor,
      organizationId: "org1",
      organizationRole: "OWNER",
      context: {},
    });
    setupSessionFindFirst.mockResolvedValue({
      id: "sess1",
      organizationId: "org1",
      status: "COLLECTING_REQUIREMENTS",
      workflowStage: "org_structure",
      requirementsJson: {
        stores: [
          { key: "a", name: "Shop A" },
          { key: "b", name: "Shop B" },
        ],
        assignments: [],
      },
    });
    setupSessionUpdate.mockResolvedValue({});
    organizationFindUnique.mockResolvedValue({ name: "Acme" });
    setupProposalFindFirst.mockResolvedValue(null);
    setupProposalUpdateMany.mockResolvedValue({ count: 0 });
    storeFindMany.mockResolvedValue([]);
    organizationMemberFindMany.mockResolvedValue([]);
  });

  it("blocks stores beyond Free plan limit and keeps executable slots", async () => {
    getOrganizationBilling.mockResolvedValue({
      plan: "free",
      effectivePlan: "free",
      maxStores: 1,
      maxSeats: 2,
      storeCount: 0,
      seatCount: 1,
    });
    setupProposalCreate.mockImplementation(async ({ data }: { data: { snapshotJson: unknown } }) => ({
      id: "prop1",
      version: 1,
      status: "awaiting_approval",
      snapshotJson: data.snapshotJson,
      approvedAt: null,
      approvedByUserId: null,
    }));
    setupSessionUpdate.mockResolvedValue({
      id: "sess1",
      organizationId: "org1",
      status: "AWAITING_APPROVAL",
      activeProposalId: "prop1",
    });

    const result = await generateSetupProposal(actor, "sess1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.actions).toHaveLength(1);
    expect(result.snapshot.actions[0]?.type).toBe("create_store");
    expect(result.snapshot.blocked.some((b) => b.code === "STORE_LIMIT")).toBe(
      true,
    );
  });

  it("blocks unregistered assignment emails", async () => {
    setupSessionFindFirst.mockResolvedValue({
      id: "sess1",
      organizationId: "org1",
      status: "COLLECTING_REQUIREMENTS",
      workflowStage: "org_structure",
      requirementsJson: {
        stores: [{ key: "a", name: "Shop A" }],
        assignments: [
          { email: "missing@example.com", storeKey: "a", memberRole: "operator" },
        ],
      },
    });
    getOrganizationBilling.mockResolvedValue({
      plan: "standard",
      effectivePlan: "standard",
      maxStores: null,
      maxSeats: null,
      storeCount: 0,
      seatCount: 1,
    });
    userFindUnique.mockResolvedValue(null);
    setupProposalCreate.mockImplementation(async ({ data }: { data: { snapshotJson: unknown } }) => ({
      id: "prop1",
      version: 1,
      status: "awaiting_approval",
      snapshotJson: data.snapshotJson,
    }));
    setupSessionUpdate.mockResolvedValue({
      id: "sess1",
      status: "AWAITING_APPROVAL",
      activeProposalId: "prop1",
    });

    const result = await generateSetupProposal(actor, "sess1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.blocked.some((b) => b.code === "USER_NOT_REGISTERED")).toBe(
      true,
    );
  });
});

describe("approveSetupProposal", () => {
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

  it("rejects version mismatch", async () => {
    setupSessionFindFirst.mockResolvedValue({
      id: "sess1",
      organizationId: "org1",
      status: "AWAITING_APPROVAL",
      workflowStage: "org_structure",
      activeProposalId: "prop1",
    });
    setupProposalFindFirst.mockResolvedValue({
      id: "prop1",
      version: 2,
      workflowStage: "org_structure",
      status: "awaiting_approval",
      snapshotJson: { actions: [{ key: "a", type: "create_store" }] },
    });
    const result = await approveSetupProposal(actor, "sess1", "prop1", 1);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(409);
  });

  it("rejects superseded proposals", async () => {
    setupSessionFindFirst.mockResolvedValue({
      id: "sess1",
      organizationId: "org1",
      status: "AWAITING_APPROVAL",
      workflowStage: "org_structure",
      activeProposalId: "prop1",
    });
    setupProposalFindFirst.mockResolvedValue({
      id: "prop1",
      version: 1,
      workflowStage: "org_structure",
      status: "superseded",
      snapshotJson: { actions: [{ key: "a" }] },
    });
    const result = await approveSetupProposal(actor, "sess1", "prop1", 1);
    expect(result.ok).toBe(false);
  });

  it("records approval for a valid proposal", async () => {
    setupSessionFindFirst.mockResolvedValue({
      id: "sess1",
      organizationId: "org1",
      status: "AWAITING_APPROVAL",
      workflowStage: "org_structure",
      activeProposalId: "prop1",
    });
    setupProposalFindFirst.mockResolvedValue({
      id: "prop1",
      version: 1,
      workflowStage: "org_structure",
      status: "awaiting_approval",
      snapshotJson: {
        actions: [{ key: "create_store:a", type: "create_store" }],
      },
    });
    setupProposalUpdate.mockResolvedValue({
      id: "prop1",
      version: 1,
      status: "approved",
      approvedByUserId: actor.id,
      approvedAt: new Date(),
    });
    setupSessionUpdate.mockResolvedValue({
      id: "sess1",
      status: "AWAITING_APPROVAL",
      activeProposalId: "prop1",
    });

    const result = await approveSetupProposal(actor, "sess1", "prop1", 1);
    expect(result.ok).toBe(true);
    expect(setupProposalUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "approved",
          approvedByUserId: actor.id,
        }),
      }),
    );
  });
});
