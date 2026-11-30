import type { SetupProposal, SetupSession } from "@prisma/client";
import { prisma } from "@/server/db/client";
import type { PolicyUser } from "@/lib/rbac";
import { requireSetupAgentAccess } from "@/server/setup-agent/access";
import {
  canApproveProposal,
  canGenerateProposal,
  canSkipWorkflowStage,
} from "@/server/setup-agent/state-machine";
import {
  parseRequirements,
  type SetupServiceFailure,
} from "@/server/setup-agent/session-service";
import { buildStageSnapshot } from "@/server/setup-agent/stage-proposal";
import {
  nextWorkflowStage,
  type ProposalSnapshot,
} from "@/server/setup-agent/types";

export async function generateSetupProposal(
  user: PolicyUser,
  sessionId: string,
  preferredOrganizationId?: string | null,
): Promise<
  | {
      ok: true;
      session: SetupSession;
      proposal: SetupProposal;
      snapshot: ProposalSnapshot;
    }
  | SetupServiceFailure
> {
  const access = await requireSetupAgentAccess(user, preferredOrganizationId);
  if (!access.ok) {
    return { ok: false, status: access.status, error: access.error };
  }

  const session = await prisma.setupSession.findFirst({
    where: { id: sessionId, organizationId: access.organizationId },
  });
  if (!session) {
    return { ok: false, status: 404, error: "Setup session not found." };
  }
  if (session.workflowStage === "completed") {
    return { ok: false, status: 409, error: "Setup workflow is already completed." };
  }
  if (!canGenerateProposal(session.status)) {
    return {
      ok: false,
      status: 409,
      error: `Cannot generate a proposal while session is ${session.status}.`,
    };
  }

  const requirements = parseRequirements(session.requirementsJson);
  if (!requirements) {
    return {
      ok: false,
      status: 400,
      error: "Requirements are invalid. Save them again.",
    };
  }

  await prisma.setupSession.update({
    where: { id: session.id },
    data: { status: "VALIDATING" },
  });

  const org = await prisma.organization.findUnique({
    where: { id: access.organizationId },
    select: { name: true },
  });
  if (!org) {
    return { ok: false, status: 404, error: "Organization not found." };
  }

  const latest = await prisma.setupProposal.findFirst({
    where: { sessionId: session.id },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  const version = (latest?.version ?? 0) + 1;

  let snapshot: ProposalSnapshot;
  try {
    snapshot = await buildStageSnapshot({
      organizationId: access.organizationId,
      organizationName: org.name,
      version,
      workflowStage: session.workflowStage,
      requirements,
      sessionId: session.id,
    });
  } catch {
    await prisma.setupSession.update({
      where: { id: session.id },
      data: { status: "COLLECTING_REQUIREMENTS" },
    });
    return {
      ok: false,
      status: 500,
      error: "Could not validate setup requirements.",
    };
  }

  // Supersede only proposals for the current workflow stage.
  await prisma.setupProposal.updateMany({
    where: {
      sessionId: session.id,
      workflowStage: session.workflowStage,
      status: { in: ["draft", "awaiting_approval", "approved"] },
    },
    data: { status: "superseded" },
  });

  const proposal = await prisma.setupProposal.create({
    data: {
      sessionId: session.id,
      organizationId: access.organizationId,
      version,
      workflowStage: session.workflowStage,
      status: "awaiting_approval",
      snapshotJson: snapshot,
    },
  });

  const updated = await prisma.setupSession.update({
    where: { id: session.id },
    data: {
      status: "AWAITING_APPROVAL",
      activeProposalId: proposal.id,
    },
  });

  return { ok: true, session: updated, proposal, snapshot };
}

export async function approveSetupProposal(
  user: PolicyUser,
  sessionId: string,
  proposalId: string,
  expectedVersion: number,
  preferredOrganizationId?: string | null,
): Promise<
  | { ok: true; session: SetupSession; proposal: SetupProposal }
  | SetupServiceFailure
> {
  const access = await requireSetupAgentAccess(user, preferredOrganizationId);
  if (!access.ok) {
    return { ok: false, status: access.status, error: access.error };
  }

  const session = await prisma.setupSession.findFirst({
    where: { id: sessionId, organizationId: access.organizationId },
  });
  if (!session) {
    return { ok: false, status: 404, error: "Setup session not found." };
  }
  if (!canApproveProposal(session.status)) {
    return {
      ok: false,
      status: 409,
      error: `Cannot approve while session is ${session.status}.`,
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
  if (proposal.version !== expectedVersion) {
    return {
      ok: false,
      status: 409,
      error: "Proposal version mismatch. Reload and review the latest proposal.",
    };
  }
  if (proposal.status === "superseded" || proposal.status === "rejected") {
    return {
      ok: false,
      status: 409,
      error: "This proposal is no longer valid.",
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
      error: "This proposal is not the active proposal for the session.",
    };
  }

  const snapshot = proposal.snapshotJson as ProposalSnapshot;
  if (!snapshot.actions?.length) {
    return {
      ok: false,
      status: 400,
      error:
        "Proposal has no executable actions. Adjust requirements, skip this stage, or upgrade your plan.",
    };
  }

  const updatedProposal = await prisma.setupProposal.update({
    where: { id: proposal.id },
    data: {
      status: "approved",
      approvedByUserId: user.id,
      approvedAt: new Date(),
    },
  });

  const updatedSession = await prisma.setupSession.update({
    where: { id: session.id },
    data: {
      status: "AWAITING_APPROVAL",
      activeProposalId: proposal.id,
    },
  });

  return { ok: true, session: updatedSession, proposal: updatedProposal };
}

/**
 * Skip catalogue / pricing / opening_stock when the customer has nothing to configure.
 * Does not skip org_structure.
 */
export async function skipSetupWorkflowStage(
  user: PolicyUser,
  sessionId: string,
  preferredOrganizationId?: string | null,
): Promise<{ ok: true; session: SetupSession } | SetupServiceFailure> {
  const access = await requireSetupAgentAccess(user, preferredOrganizationId);
  if (!access.ok) {
    return { ok: false, status: access.status, error: access.error };
  }

  const session = await prisma.setupSession.findFirst({
    where: { id: sessionId, organizationId: access.organizationId },
  });
  if (!session) {
    return { ok: false, status: 404, error: "Setup session not found." };
  }
  if (!canSkipWorkflowStage(session.status, session.workflowStage)) {
    return {
      ok: false,
      status: 409,
      error: `Cannot skip stage ${session.workflowStage} while status is ${session.status}.`,
    };
  }

  await prisma.setupProposal.updateMany({
    where: {
      sessionId: session.id,
      workflowStage: session.workflowStage,
      status: { in: ["draft", "awaiting_approval", "approved"] },
    },
    data: { status: "superseded" },
  });

  const next = nextWorkflowStage(session.workflowStage);
  const updated = await prisma.setupSession.update({
    where: { id: session.id },
    data:
      next === "completed"
        ? {
            workflowStage: "completed",
            status: "COMPLETED",
            activeProposalId: null,
            completedAt: new Date(),
            executionLockAt: null,
          }
        : {
            workflowStage: next,
            status: "COLLECTING_REQUIREMENTS",
            activeProposalId: null,
            executionLockAt: null,
          },
  });

  return { ok: true, session: updated };
}
