import type { SetupActionLog, SetupProposal, SetupSession } from "@prisma/client";
import type { SessionDetail } from "@/server/setup-agent/session-service";
import type { ProposalSnapshot } from "@/server/setup-agent/types";

export function serializeSession(session: SetupSession) {
  return {
    id: session.id,
    organizationId: session.organizationId,
    createdByUserId: session.createdByUserId,
    status: session.status,
    workflowStage: session.workflowStage,
    activeProposalId: session.activeProposalId,
    executionLockAt: session.executionLockAt?.toISOString() ?? null,
    cancelledAt: session.cancelledAt?.toISOString() ?? null,
    completedAt: session.completedAt?.toISOString() ?? null,
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
  };
}

export function serializeProposal(proposal: {
  id: string;
  version: number;
  status: string;
  snapshotJson: unknown;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  workflowStage?: string;
}) {
  return {
    id: proposal.id,
    version: proposal.version,
    status: proposal.status,
    workflowStage: proposal.workflowStage ?? null,
    snapshot: proposal.snapshotJson as ProposalSnapshot,
    approvedAt: proposal.approvedAt?.toISOString() ?? null,
    approvedByUserId: proposal.approvedByUserId,
  };
}

export function serializeAction(action: SetupActionLog | SessionDetail["actions"][number]) {
  return {
    id: action.id,
    actionKey: action.actionKey,
    actionType: action.actionType,
    status: action.status,
    errorMessage: "errorMessage" in action ? action.errorMessage : null,
    result: "resultJson" in action ? action.resultJson : null,
    attemptCount: action.attemptCount,
  };
}

export function serializeSessionDetail(detail: SessionDetail) {
  return {
    session: serializeSession(detail.session),
    requirements: detail.requirements,
    proposal: detail.proposal ? serializeProposal(detail.proposal) : null,
    actions: detail.actions.map(serializeAction),
    configurationComplete:
      detail.session.status === "COMPLETED" &&
      detail.session.workflowStage === "completed",
    operationallyReady: false,
  };
}

export function serializeExecuteResult(params: {
  session: SetupSession;
  proposal: SetupProposal;
  actions: SetupActionLog[];
  configurationComplete: boolean;
  stageAdvanced?: boolean;
}) {
  return {
    session: serializeSession(params.session),
    proposal: serializeProposal({
      id: params.proposal.id,
      version: params.proposal.version,
      status: params.proposal.status,
      workflowStage: params.proposal.workflowStage,
      snapshotJson: params.proposal.snapshotJson,
      approvedAt: params.proposal.approvedAt,
      approvedByUserId: params.proposal.approvedByUserId,
    }),
    actions: params.actions.map(serializeAction),
    configurationComplete: params.configurationComplete,
    stageAdvanced: Boolean(params.stageAdvanced),
    operationallyReady: false,
  };
}
