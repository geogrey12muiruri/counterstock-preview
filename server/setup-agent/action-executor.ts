import type { SetupActionLog, SetupProposal, SetupSession } from "@prisma/client";
import { prisma } from "@/server/db/client";
import type { PolicyUser } from "@/lib/rbac";
import { createStoreForOrganization } from "@/server/tenancy/store-service";
import { assignStoreMember } from "@/server/tenancy/store-member-service";
import { importProductsFromCsv } from "@/server/catalogue/product-import-service";
import { setStoreSkuPrice } from "@/server/pricing/pricing-service";
import { initializeOpeningStock } from "@/server/inventory/inventory-commands";
import { requireSetupAgentAccess } from "@/server/setup-agent/access";
import {
  canExecuteApproved,
  EXECUTION_LOCK_TTL_MS,
} from "@/server/setup-agent/state-machine";
import {
  parseRequirements,
  type SetupServiceFailure,
} from "@/server/setup-agent/session-service";
import { sha256Text } from "@/server/setup-agent/stage-proposal";
import {
  nextWorkflowStage,
  type ProposalAction,
  type ProposalSnapshot,
} from "@/server/setup-agent/types";

function idempotencyKey(
  organizationId: string,
  proposalId: string,
  actionKey: string,
): string {
  return `${organizationId}:${proposalId}:${actionKey}`;
}

async function ensureActionRows(
  session: SetupSession,
  proposal: SetupProposal,
  snapshot: ProposalSnapshot,
): Promise<SetupActionLog[]> {
  const rows: SetupActionLog[] = [];
  for (const action of snapshot.actions) {
    const key = idempotencyKey(
      session.organizationId,
      proposal.id,
      action.key,
    );
    const existing = await prisma.setupActionLog.findUnique({
      where: {
        organizationId_idempotencyKey: {
          organizationId: session.organizationId,
          idempotencyKey: key,
        },
      },
    });
    if (existing) {
      rows.push(existing);
      continue;
    }
    try {
      const created = await prisma.setupActionLog.create({
        data: {
          sessionId: session.id,
          proposalId: proposal.id,
          organizationId: session.organizationId,
          actionKey: action.key,
          actionType: action.type,
          idempotencyKey: key,
          inputJson: action.input,
          status: "pending",
        },
      });
      rows.push(created);
    } catch {
      const raced = await prisma.setupActionLog.findUnique({
        where: {
          organizationId_idempotencyKey: {
            organizationId: session.organizationId,
            idempotencyKey: key,
          },
        },
      });
      if (!raced) throw new Error("ACTION_LOG_CREATE_FAILED");
      rows.push(raced);
    }
  }
  return rows;
}

async function acquireExecutionLock(
  sessionId: string,
  organizationId: string,
  fromStatuses: Array<SetupSession["status"]>,
): Promise<SetupSession | null> {
  const result = await prisma.setupSession.updateMany({
    where: {
      id: sessionId,
      organizationId,
      status: { in: fromStatuses },
    },
    data: {
      status: "EXECUTING",
      executionLockAt: new Date(),
    },
  });
  if (result.count !== 1) return null;
  return prisma.setupSession.findFirst({
    where: { id: sessionId, organizationId },
  });
}

/**
 * If EXECUTING lock is older than TTL, reclaim to PARTIALLY_COMPLETED/FAILED
 * so a retry can proceed.
 */
export async function reclaimStaleExecutionLock(
  session: SetupSession,
): Promise<SetupSession> {
  if (session.status !== "EXECUTING" || !session.executionLockAt) {
    return session;
  }
  const age = Date.now() - session.executionLockAt.getTime();
  if (age < EXECUTION_LOCK_TTL_MS) return session;

  const actions = session.activeProposalId
    ? await prisma.setupActionLog.findMany({
        where: { proposalId: session.activeProposalId },
      })
    : [];
  const nextStatus = finalizeStageStatus(actions);
  const reclaimedStatus =
    nextStatus === "stage_complete" ? "PARTIALLY_COMPLETED" : nextStatus;

  return prisma.setupSession.update({
    where: { id: session.id },
    data: {
      status:
        reclaimedStatus === "FAILED" || reclaimedStatus === "PARTIALLY_COMPLETED"
          ? reclaimedStatus
          : "PARTIALLY_COMPLETED",
      executionLockAt: null,
    },
  });
}

async function resolveStoreIdForAssign(
  action: Extract<ProposalAction, { type: "assign_store_member" }>,
  actionRows: SetupActionLog[],
): Promise<{ ok: true; storeId: string } | { ok: false; error: string }> {
  if (action.input.existingStoreId) {
    return { ok: true, storeId: action.input.existingStoreId };
  }
  if (!action.input.storeActionKey) {
    return { ok: false, error: "Assignment is missing a store reference." };
  }
  const createRow = actionRows.find(
    (r) => r.actionKey === action.input.storeActionKey,
  );
  if (!createRow) {
    return { ok: false, error: "Referenced store action was not found." };
  }
  if (createRow.status !== "succeeded") {
    return {
      ok: false,
      error: "Store must be created before assigning members.",
    };
  }
  const result = createRow.resultJson as { storeId?: string } | null;
  if (!result?.storeId) {
    return { ok: false, error: "Store creation result is missing storeId." };
  }
  return { ok: true, storeId: result.storeId };
}

async function recoverCreateStoreIfExists(
  organizationId: string,
  code: string,
): Promise<{ storeId: string; name: string; code: string | null } | null> {
  const store = await prisma.store.findFirst({
    where: { organizationId, code },
    select: { id: true, name: true, code: true },
  });
  if (!store) return null;
  return { storeId: store.id, name: store.name, code: store.code };
}

async function runCreateStore(
  actor: PolicyUser,
  action: Extract<ProposalAction, { type: "create_store" }>,
): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
  const recovered = await recoverCreateStoreIfExists(
    action.input.organizationId,
    action.input.code,
  );
  if (recovered) return { ok: true, result: recovered };

  const created = await createStoreForOrganization(actor, {
    name: action.input.name,
    code: action.input.code,
    organizationId: action.input.organizationId,
  });
  if (!created.ok) {
    const again = await recoverCreateStoreIfExists(
      action.input.organizationId,
      action.input.code,
    );
    if (again) return { ok: true, result: again };
    return { ok: false, error: created.error };
  }
  return {
    ok: true,
    result: {
      storeId: created.store.id,
      name: created.store.name,
      code: created.store.code,
    },
  };
}

async function runAssign(
  actor: PolicyUser,
  action: Extract<ProposalAction, { type: "assign_store_member" }>,
  storeId: string,
): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
  const assigned = await assignStoreMember(actor, storeId, {
    email: action.input.email,
    memberRole: action.input.memberRole,
  });
  if (!assigned.ok) {
    if (assigned.status === 409) {
      return {
        ok: true,
        result: {
          storeId,
          email: action.input.email,
          alreadyMember: true,
        },
      };
    }
    return { ok: false, error: assigned.error };
  }
  return {
    ok: true,
    result: {
      storeId,
      userId: assigned.member.userId,
      email: assigned.member.email,
      memberRole: assigned.member.memberRole,
    },
  };
}

async function runImportProducts(
  actor: PolicyUser,
  session: SetupSession,
  action: Extract<ProposalAction, { type: "import_products" }>,
): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
  const requirements = parseRequirements(session.requirementsJson);
  const csvText = requirements?.catalogue?.csvText;
  if (!csvText) {
    return { ok: false, error: "Catalogue CSV is missing from session requirements." };
  }
  if (sha256Text(csvText) !== action.input.csvSha256) {
    return {
      ok: false,
      error: "Catalogue CSV changed since the proposal was generated. Create a new proposal.",
    };
  }

  const imported = await importProductsFromCsv(actor, {
    csvText,
    storeId: action.input.storeId,
    activate: action.input.activate,
    enableForStore: action.input.enableForStore,
    createMissingCategories: action.input.createMissingCategories,
  });
  if (!imported.ok) {
    return { ok: false, error: imported.error };
  }
  return {
    ok: true,
    result: {
      storeId: action.input.storeId,
      total: imported.report.total,
      succeeded: imported.report.succeeded,
      failed: imported.report.failed,
      skipped: imported.report.skipped,
      existing: imported.report.existing,
    },
  };
}

async function runSetPrice(
  actor: PolicyUser,
  action: Extract<ProposalAction, { type: "set_store_sku_price" }>,
): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
  const result = await setStoreSkuPrice(actor, {
    storeId: action.input.storeId,
    skuId: action.input.skuId,
    unitPrice: action.input.unitPrice,
  });
  if (!result.ok) return { ok: false, error: result.error };
  return {
    ok: true,
    result: {
      storeId: result.price.storeId,
      skuId: result.price.skuId,
      unitPrice: result.price.unitPrice,
    },
  };
}

async function runOpeningStock(
  actor: PolicyUser,
  action: Extract<ProposalAction, { type: "record_opening_stock" }>,
): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
  const result = await initializeOpeningStock(actor, {
    warehouseId: action.input.warehouseId,
    skuId: action.input.skuId,
    quantity: action.input.quantity,
    ...(action.input.notes ? { notes: action.input.notes } : {}),
  });
  if (!result.ok) {
    if (result.code === "OPENING_ALREADY_SET") {
      return {
        ok: true,
        result: {
          warehouseId: action.input.warehouseId,
          skuId: action.input.skuId,
          alreadySet: true,
        },
      };
    }
    return { ok: false, error: result.error };
  }
  return {
    ok: true,
    result: {
      warehouseId: action.input.warehouseId,
      skuId: action.input.skuId,
      quantityAfter: result.quantityAfter,
      movementId: result.movementId,
    },
  };
}

async function markActionRunning(
  row: SetupActionLog,
  actorUserId: string,
): Promise<SetupActionLog | null> {
  const updated = await prisma.setupActionLog.updateMany({
    where: {
      id: row.id,
      status: { in: ["pending", "failed"] },
    },
    data: {
      status: "running",
      actorUserId,
      startedAt: new Date(),
      attemptCount: { increment: 1 },
      errorMessage: null,
    },
  });
  if (updated.count !== 1) {
    return prisma.setupActionLog.findUnique({ where: { id: row.id } });
  }
  return prisma.setupActionLog.findUnique({ where: { id: row.id } });
}

async function markActionSucceeded(
  rowId: string,
  result: unknown,
): Promise<void> {
  await prisma.setupActionLog.update({
    where: { id: rowId },
    data: {
      status: "succeeded",
      resultJson: result as object,
      finishedAt: new Date(),
      errorMessage: null,
    },
  });
}

async function markActionFailed(rowId: string, error: string): Promise<void> {
  await prisma.setupActionLog.update({
    where: { id: rowId },
    data: {
      status: "failed",
      errorMessage: error,
      finishedAt: new Date(),
    },
  });
}

function finalizeStageStatus(
  rows: SetupActionLog[],
): "stage_complete" | "PARTIALLY_COMPLETED" | "FAILED" {
  const actionable = rows.filter((r) => r.status !== "skipped");
  if (actionable.length === 0) return "FAILED";
  const succeeded = actionable.filter((r) => r.status === "succeeded").length;
  const failed = actionable.filter((r) => r.status === "failed").length;
  const pending = actionable.filter(
    (r) => r.status === "pending" || r.status === "running",
  ).length;
  if (succeeded === actionable.length) return "stage_complete";
  if (succeeded > 0 && (failed > 0 || pending > 0)) return "PARTIALLY_COMPLETED";
  if (failed > 0 && succeeded === 0) return "FAILED";
  return "PARTIALLY_COMPLETED";
}

export type ExecuteResult = {
  session: SetupSession;
  proposal: SetupProposal;
  actions: SetupActionLog[];
  configurationComplete: boolean;
  stageAdvanced: boolean;
};

/**
 * Execute (or retry) an approved proposal.
 * Idempotent per action via SetupActionLog + domain recovery rules.
 */
export async function executeApprovedSetup(
  user: PolicyUser,
  sessionId: string,
  proposalId: string,
  preferredOrganizationId?: string | null,
): Promise<{ ok: true; result: ExecuteResult } | SetupServiceFailure> {
  const access = await requireSetupAgentAccess(user, preferredOrganizationId);
  if (!access.ok) {
    return { ok: false, status: access.status, error: access.error };
  }

  let session = await prisma.setupSession.findFirst({
    where: { id: sessionId, organizationId: access.organizationId },
  });
  if (!session) {
    return { ok: false, status: 404, error: "Setup session not found." };
  }

  session = await reclaimStaleExecutionLock(session);

  if (!canExecuteApproved(session.status) && session.status !== "EXECUTING") {
    return {
      ok: false,
      status: 409,
      error: `Cannot execute while session is ${session.status}.`,
    };
  }
  if (session.status === "EXECUTING") {
    return {
      ok: false,
      status: 409,
      error: "Execution is already in progress. Retry shortly if it stalled.",
    };
  }

  const proposal = await prisma.setupProposal.findFirst({
    where: {
      id: proposalId,
      sessionId: session.id,
      organizationId: access.organizationId,
    },
  });
  if (!proposal) {
    return { ok: false, status: 404, error: "Proposal not found." };
  }
  if (proposal.status !== "approved") {
    return {
      ok: false,
      status: 409,
      error: "Proposal must be approved before execution.",
    };
  }
  if (proposal.workflowStage !== session.workflowStage) {
    return {
      ok: false,
      status: 409,
      error: "Proposal does not match the current workflow stage.",
    };
  }
  if (session.activeProposalId && session.activeProposalId !== proposal.id) {
    return {
      ok: false,
      status: 409,
      error: "Approved proposal is not the active proposal.",
    };
  }

  const locked = await acquireExecutionLock(session.id, access.organizationId, [
    "AWAITING_APPROVAL",
    "PARTIALLY_COMPLETED",
    "FAILED",
  ]);
  if (!locked) {
    return {
      ok: false,
      status: 409,
      error: "Could not acquire execution lock. Another execution may be running.",
    };
  }

  const snapshot = proposal.snapshotJson as ProposalSnapshot;
  let actionRows: SetupActionLog[];
  try {
    actionRows = await ensureActionRows(locked, proposal, snapshot);
  } catch {
    await prisma.setupSession.update({
      where: { id: locked.id },
      data: { status: "FAILED", executionLockAt: null },
    });
    return { ok: false, status: 500, error: "Could not prepare action log." };
  }

  const actionByKey = new Map(snapshot.actions.map((a) => [a.key, a]));

  for (const row of actionRows) {
    if (row.status === "succeeded" || row.status === "skipped") continue;

    const action = actionByKey.get(row.actionKey);
    if (!action) {
      await markActionFailed(row.id, "Action missing from proposal snapshot.");
      continue;
    }

    const running = await markActionRunning(row, user.id);
    if (!running || running.status === "succeeded") continue;
    if (running.status !== "running") continue;

    if (action.type === "create_store") {
      if (action.input.organizationId !== access.organizationId) {
        await markActionFailed(running.id, "Organization mismatch.");
        continue;
      }
      const outcome = await runCreateStore(user, action);
      if (outcome.ok) await markActionSucceeded(running.id, outcome.result);
      else await markActionFailed(running.id, outcome.error);
      continue;
    }

    if (action.type === "assign_store_member") {
      const latestRows = await prisma.setupActionLog.findMany({
        where: { proposalId: proposal.id },
      });
      const storeRef = await resolveStoreIdForAssign(action, latestRows);
      if (!storeRef.ok) {
        await markActionFailed(running.id, storeRef.error);
        continue;
      }
      const store = await prisma.store.findFirst({
        where: {
          id: storeRef.storeId,
          organizationId: access.organizationId,
        },
        select: { id: true },
      });
      if (!store) {
        await markActionFailed(running.id, "Store is not in this organization.");
        continue;
      }
      const outcome = await runAssign(user, action, store.id);
      if (outcome.ok) await markActionSucceeded(running.id, outcome.result);
      else await markActionFailed(running.id, outcome.error);
      continue;
    }

    if (action.type === "import_products") {
      const store = await prisma.store.findFirst({
        where: {
          id: action.input.storeId,
          organizationId: access.organizationId,
        },
        select: { id: true },
      });
      if (!store) {
        await markActionFailed(running.id, "Store is not in this organization.");
        continue;
      }
      const outcome = await runImportProducts(user, locked, action);
      if (outcome.ok) await markActionSucceeded(running.id, outcome.result);
      else await markActionFailed(running.id, outcome.error);
      continue;
    }

    if (action.type === "set_store_sku_price") {
      const store = await prisma.store.findFirst({
        where: {
          id: action.input.storeId,
          organizationId: access.organizationId,
        },
        select: { id: true },
      });
      if (!store) {
        await markActionFailed(running.id, "Store is not in this organization.");
        continue;
      }
      const outcome = await runSetPrice(user, action);
      if (outcome.ok) await markActionSucceeded(running.id, outcome.result);
      else await markActionFailed(running.id, outcome.error);
      continue;
    }

    if (action.type === "record_opening_stock") {
      const warehouse = await prisma.warehouse.findFirst({
        where: {
          id: action.input.warehouseId,
          storeId: action.input.storeId,
          organizationId: access.organizationId,
        },
        select: { id: true },
      });
      if (!warehouse) {
        await markActionFailed(
          running.id,
          "Warehouse is not in this organization.",
        );
        continue;
      }
      const outcome = await runOpeningStock(user, action);
      if (outcome.ok) await markActionSucceeded(running.id, outcome.result);
      else await markActionFailed(running.id, outcome.error);
    }
  }

  const finalActions = await prisma.setupActionLog.findMany({
    where: { proposalId: proposal.id },
    orderBy: { createdAt: "asc" },
  });
  const stageResult = finalizeStageStatus(finalActions);

  let updatedSession: SetupSession;
  let stageAdvanced = false;
  let configurationComplete = false;

  if (stageResult === "stage_complete") {
    const next = nextWorkflowStage(locked.workflowStage);
    stageAdvanced = next !== locked.workflowStage;
    if (next === "completed") {
      updatedSession = await prisma.setupSession.update({
        where: { id: locked.id },
        data: {
          workflowStage: "completed",
          status: "COMPLETED",
          executionLockAt: null,
          activeProposalId: null,
          completedAt: new Date(),
        },
      });
      configurationComplete = true;
    } else {
      updatedSession = await prisma.setupSession.update({
        where: { id: locked.id },
        data: {
          workflowStage: next,
          status: "COLLECTING_REQUIREMENTS",
          executionLockAt: null,
          activeProposalId: null,
        },
      });
    }
  } else {
    updatedSession = await prisma.setupSession.update({
      where: { id: locked.id },
      data: {
        status: stageResult,
        executionLockAt: null,
      },
    });
  }

  return {
    ok: true,
    result: {
      session: updatedSession,
      proposal,
      actions: finalActions,
      configurationComplete,
      stageAdvanced,
    },
  };
}
