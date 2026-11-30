import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  requireSetupAgentAccess,
  setupSessionFindFirst,
  setupSessionUpdateMany,
  setupSessionUpdate,
  setupProposalFindFirst,
  setupActionLogFindUnique,
  setupActionLogCreate,
  setupActionLogUpdateMany,
  setupActionLogUpdate,
  setupActionLogFindMany,
  storeFindFirst,
  createStoreForOrganization,
  assignStoreMember,
} = vi.hoisted(() => ({
  requireSetupAgentAccess: vi.fn(),
  setupSessionFindFirst: vi.fn(),
  setupSessionUpdateMany: vi.fn(),
  setupSessionUpdate: vi.fn(),
  setupProposalFindFirst: vi.fn(),
  setupActionLogFindUnique: vi.fn(),
  setupActionLogCreate: vi.fn(),
  setupActionLogUpdateMany: vi.fn(),
  setupActionLogUpdate: vi.fn(),
  setupActionLogFindMany: vi.fn(),
  storeFindFirst: vi.fn(),
  createStoreForOrganization: vi.fn(),
  assignStoreMember: vi.fn(),
}));

vi.mock("@/server/setup-agent/access", () => ({
  requireSetupAgentAccess,
}));

vi.mock("@/server/tenancy/store-service", () => ({
  createStoreForOrganization,
}));

vi.mock("@/server/tenancy/store-member-service", () => ({
  assignStoreMember,
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    setupSession: {
      findFirst: setupSessionFindFirst,
      updateMany: setupSessionUpdateMany,
      update: setupSessionUpdate,
    },
    setupProposal: {
      findFirst: setupProposalFindFirst,
    },
    setupActionLog: {
      findUnique: setupActionLogFindUnique,
      create: setupActionLogCreate,
      updateMany: setupActionLogUpdateMany,
      update: setupActionLogUpdate,
      findMany: setupActionLogFindMany,
    },
    store: {
      findFirst: storeFindFirst,
    },
  },
}));

import { executeApprovedSetup } from "@/server/setup-agent/action-executor";

const actor = { id: "owner1" };

const snapshot = {
  organizationId: "org1",
  actions: [
    {
      key: "create_store:a",
      type: "create_store" as const,
      input: { name: "A", code: "SA1A", organizationId: "org1" },
    },
    {
      key: "create_store:b",
      type: "create_store" as const,
      input: { name: "B", code: "SA1B", organizationId: "org1" },
    },
    {
      key: "create_store:c",
      type: "create_store" as const,
      input: { name: "C", code: "SA1C", organizationId: "org1" },
    },
  ],
};

function actionRow(
  partial: Partial<{
    id: string;
    actionKey: string;
    status: string;
    resultJson: unknown;
  }>,
) {
  return {
    id: partial.id ?? partial.actionKey ?? "row",
    sessionId: "sess1",
    proposalId: "prop1",
    organizationId: "org1",
    actionKey: partial.actionKey ?? "create_store:a",
    actionType: "create_store",
    idempotencyKey: `org1:prop1:${partial.actionKey ?? "create_store:a"}`,
    inputJson: {},
    status: partial.status ?? "pending",
    resultJson: partial.resultJson ?? null,
    errorMessage: null,
    attemptCount: 0,
    actorUserId: null,
    startedAt: null,
    finishedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe("executeApprovedSetup", () => {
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

  it("rejects execution without approval", async () => {
    setupSessionFindFirst.mockResolvedValue({
      id: "sess1",
      organizationId: "org1",
      status: "AWAITING_APPROVAL",
      workflowStage: "org_structure",
      activeProposalId: "prop1",
    });
    setupProposalFindFirst.mockResolvedValue({
      id: "prop1",
      status: "awaiting_approval",
      workflowStage: "org_structure",
      snapshotJson: snapshot,
    });
    const result = await executeApprovedSetup(actor, "sess1", "prop1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/approved/i);
  });

  it("rejects concurrent execution lock", async () => {
    setupSessionFindFirst.mockResolvedValueOnce({
      id: "sess1",
      organizationId: "org1",
      status: "AWAITING_APPROVAL",
      workflowStage: "org_structure",
      activeProposalId: "prop1",
    });
    setupProposalFindFirst.mockResolvedValue({
      id: "prop1",
      status: "approved",
      workflowStage: "org_structure",
      snapshotJson: snapshot,
      approvedAt: new Date(),
      approvedByUserId: actor.id,
      version: 1,
    });
    setupSessionUpdateMany.mockResolvedValue({ count: 0 });
    const result = await executeApprovedSetup(actor, "sess1", "prop1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(409);
  });

  it("skips succeeded actions and continues after partial failure", async () => {
    setupSessionFindFirst
      .mockResolvedValueOnce({
        id: "sess1",
        organizationId: "org1",
        status: "PARTIALLY_COMPLETED",
        workflowStage: "org_structure",
        activeProposalId: "prop1",
      })
      .mockResolvedValue({
        id: "sess1",
        organizationId: "org1",
        status: "EXECUTING",
        workflowStage: "org_structure",
        activeProposalId: "prop1",
      });
    setupProposalFindFirst.mockResolvedValue({
      id: "prop1",
      status: "approved",
      workflowStage: "org_structure",
      snapshotJson: snapshot,
      approvedAt: new Date(),
      approvedByUserId: actor.id,
      version: 1,
    });
    setupSessionUpdateMany.mockResolvedValue({ count: 1 });

    const rows = [
      actionRow({
        id: "r1",
        actionKey: "create_store:a",
        status: "succeeded",
        resultJson: { storeId: "st_a" },
      }),
      actionRow({ id: "r2", actionKey: "create_store:b", status: "pending" }),
      actionRow({ id: "r3", actionKey: "create_store:c", status: "pending" }),
    ];

    setupActionLogFindUnique.mockImplementation(
      async ({
        where,
      }: {
        where: { organizationId_idempotencyKey: { idempotencyKey: string } };
      }) => {
        const key = where.organizationId_idempotencyKey.idempotencyKey;
        return rows.find((r) => r.idempotencyKey === key) ?? null;
      },
    );

    setupActionLogUpdateMany.mockResolvedValue({ count: 1 });
    setupActionLogUpdate.mockImplementation(
      async ({
        where,
        data,
      }: {
        where: { id: string };
        data: { status?: string; resultJson?: unknown; errorMessage?: string };
      }) => {
        const row = rows.find((r) => r.id === where.id);
        if (row && data.status) row.status = data.status;
        if (row && data.resultJson !== undefined) row.resultJson = data.resultJson;
        if (row && data.errorMessage !== undefined) {
          (row as { errorMessage: string | null }).errorMessage =
            data.errorMessage ?? null;
        }
        return row;
      },
    );

    // First pending create succeeds, second fails.
    createStoreForOrganization
      .mockResolvedValueOnce({
        ok: true,
        store: { id: "st_b", name: "B", code: "SA1B", organizationId: "org1" },
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        error: "Store limit reached.",
      });

    storeFindFirst.mockResolvedValue(null);

    setupActionLogFindMany.mockResolvedValue(rows);
    setupSessionUpdate.mockResolvedValue({
      id: "sess1",
      organizationId: "org1",
      status: "PARTIALLY_COMPLETED",
      activeProposalId: "prop1",
    });

    // markActionRunning returns running row
    setupActionLogFindUnique.mockImplementation(
      async ({
        where,
      }: {
        where:
          | { organizationId_idempotencyKey: { idempotencyKey: string } }
          | { id: string };
      }) => {
        if ("id" in where) {
          const row = rows.find((r) => r.id === where.id);
          if (row) return { ...row, status: "running" };
          return null;
        }
        const key = where.organizationId_idempotencyKey.idempotencyKey;
        return rows.find((r) => r.idempotencyKey === key) ?? null;
      },
    );

    const result = await executeApprovedSetup(actor, "sess1", "prop1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(createStoreForOrganization).toHaveBeenCalledTimes(2);
    expect(result.result.configurationComplete).toBe(false);
    expect(setupSessionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "PARTIALLY_COMPLETED" }),
      }),
    );
  });

  it("treats existing store code as idempotent success and advances stage", async () => {
    setupSessionFindFirst
      .mockResolvedValueOnce({
        id: "sess1",
        organizationId: "org1",
        status: "FAILED",
        workflowStage: "org_structure",
        activeProposalId: "prop1",
      })
      .mockResolvedValue({
        id: "sess1",
        organizationId: "org1",
        status: "EXECUTING",
        workflowStage: "org_structure",
        activeProposalId: "prop1",
      });
    setupProposalFindFirst.mockResolvedValue({
      id: "prop1",
      status: "approved",
      workflowStage: "org_structure",
      snapshotJson: {
        organizationId: "org1",
        actions: [snapshot.actions[0]],
      },
      approvedAt: new Date(),
      approvedByUserId: actor.id,
      version: 1,
    });
    setupSessionUpdateMany.mockResolvedValue({ count: 1 });

    const row = actionRow({
      id: "r1",
      actionKey: "create_store:a",
      status: "failed",
    });
    setupActionLogFindUnique.mockImplementation(
      async ({
        where,
      }: {
        where:
          | { organizationId_idempotencyKey: { idempotencyKey: string } }
          | { id: string };
      }) => {
        if ("id" in where) return { ...row, status: "running" };
        return row;
      },
    );
    setupActionLogUpdateMany.mockResolvedValue({ count: 1 });
    setupActionLogUpdate.mockResolvedValue(row);
    storeFindFirst.mockResolvedValue({
      id: "st_a",
      name: "A",
      code: "SA1A",
    });
    setupActionLogFindMany.mockResolvedValue([
      { ...row, status: "succeeded", resultJson: { storeId: "st_a" } },
    ]);
    setupSessionUpdate.mockResolvedValue({
      id: "sess1",
      status: "COLLECTING_REQUIREMENTS",
      workflowStage: "catalogue",
      organizationId: "org1",
    });

    const result = await executeApprovedSetup(actor, "sess1", "prop1");
    expect(result.ok).toBe(true);
    expect(createStoreForOrganization).not.toHaveBeenCalled();
    expect(setupActionLogUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "succeeded" }),
      }),
    );
    expect(setupSessionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          workflowStage: "catalogue",
          status: "COLLECTING_REQUIREMENTS",
        }),
      }),
    );
  });
});
