import type { SetupSession, SetupSessionStatus } from "@prisma/client";
import { prisma } from "@/server/db/client";
import type { PolicyUser } from "@/lib/rbac";
import {
  canCancelSetupSession,
  canEditRequirements,
  isTerminalSetupStatus,
} from "@/server/setup-agent/state-machine";
import {
  setupRequirementsSchema,
  type SetupRequirements,
} from "@/server/setup-agent/types";
import { requireSetupAgentAccess } from "@/server/setup-agent/access";

export type SetupServiceFailure = {
  ok: false;
  status: 400 | 401 | 403 | 404 | 409 | 500;
  error: string;
};

const ACTIVE_WHERE = {
  status: {
    notIn: ["COMPLETED", "CANCELLED"] as SetupSessionStatus[],
  },
};

export async function getActiveSetupSession(
  organizationId: string,
): Promise<SetupSession | null> {
  return prisma.setupSession.findFirst({
    where: { organizationId, ...ACTIVE_WHERE },
    orderBy: { createdAt: "desc" },
  });
}

export async function getSetupSessionForOrg(
  sessionId: string,
  organizationId: string,
): Promise<SetupSession | null> {
  return prisma.setupSession.findFirst({
    where: { id: sessionId, organizationId },
  });
}

export async function startOrGetSetupSession(
  user: PolicyUser,
  preferredOrganizationId?: string | null,
): Promise<
  | { ok: true; session: SetupSession; created: boolean }
  | SetupServiceFailure
> {
  const access = await requireSetupAgentAccess(user, preferredOrganizationId);
  if (!access.ok) {
    return { ok: false, status: access.status, error: access.error };
  }

  const existing = await getActiveSetupSession(access.organizationId);
  if (existing) {
    return { ok: true, session: existing, created: false };
  }

  try {
    const session = await prisma.setupSession.create({
      data: {
        organizationId: access.organizationId,
        createdByUserId: user.id,
        status: "COLLECTING_REQUIREMENTS",
        requirementsJson: {
          stores: [],
          assignments: [],
        },
      },
    });
    return { ok: true, session, created: true };
  } catch (err) {
    // Race: another request created the active session.
    const raced = await getActiveSetupSession(access.organizationId);
    if (raced) {
      return { ok: true, session: raced, created: false };
    }
    console.error("[setup-agent] start session failed", err);
    return { ok: false, status: 500, error: "Could not start setup session." };
  }
}

export async function saveSetupRequirements(
  user: PolicyUser,
  sessionId: string,
  raw: unknown,
  preferredOrganizationId?: string | null,
): Promise<{ ok: true; session: SetupSession } | SetupServiceFailure> {
  const access = await requireSetupAgentAccess(user, preferredOrganizationId);
  if (!access.ok) {
    return { ok: false, status: access.status, error: access.error };
  }

  const parsed = setupRequirementsSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: parsed.error.issues[0]?.message ?? "Invalid requirements.",
    };
  }

  const storeKeys = new Set(parsed.data.stores.map((s) => s.key));
  if (storeKeys.size !== parsed.data.stores.length) {
    return { ok: false, status: 400, error: "Store keys must be unique." };
  }

  for (const a of parsed.data.assignments) {
    if (a.storeKey && !storeKeys.has(a.storeKey)) {
      return {
        ok: false,
        status: 400,
        error: `Assignment references unknown store key "${a.storeKey}".`,
      };
    }
  }

  const session = await getSetupSessionForOrg(sessionId, access.organizationId);
  if (!session) {
    return { ok: false, status: 404, error: "Setup session not found." };
  }
  if (!canEditRequirements(session.status)) {
    return {
      ok: false,
      status: 409,
      error: `Cannot edit requirements while session is ${session.status}.`,
    };
  }
  if (session.status === "EXECUTING") {
    return {
      ok: false,
      status: 409,
      error: "Cannot edit requirements during execution.",
    };
  }

  // Editing requirements invalidates proposals for the *current* stage only.
  await prisma.setupProposal.updateMany({
    where: {
      sessionId: session.id,
      workflowStage: session.workflowStage,
      status: { in: ["awaiting_approval", "approved", "draft"] },
    },
    data: { status: "superseded" },
  });

  const updated = await prisma.setupSession.update({
    where: { id: session.id },
    data: {
      requirementsJson: parsed.data,
      status: "COLLECTING_REQUIREMENTS",
      activeProposalId: null,
    },
  });

  return { ok: true, session: updated };
}

export function parseRequirements(
  json: unknown,
): SetupRequirements | null {
  const parsed = setupRequirementsSchema.safeParse(json ?? { stores: [], assignments: [] });
  return parsed.success ? parsed.data : null;
}

export async function cancelSetupSession(
  user: PolicyUser,
  sessionId: string,
  preferredOrganizationId?: string | null,
): Promise<{ ok: true; session: SetupSession } | SetupServiceFailure> {
  const access = await requireSetupAgentAccess(user, preferredOrganizationId);
  if (!access.ok) {
    return { ok: false, status: access.status, error: access.error };
  }

  const session = await getSetupSessionForOrg(sessionId, access.organizationId);
  if (!session) {
    return { ok: false, status: 404, error: "Setup session not found." };
  }
  if (!canCancelSetupSession(session.status)) {
    return {
      ok: false,
      status: 409,
      error: `Cannot cancel a session in status ${session.status}.`,
    };
  }
  if (isTerminalSetupStatus(session.status)) {
    return { ok: false, status: 409, error: "Session is already closed." };
  }

  const updated = await prisma.setupSession.update({
    where: { id: session.id },
    data: {
      status: "CANCELLED",
      cancelledAt: new Date(),
      executionLockAt: null,
    },
  });
  return { ok: true, session: updated };
}

export type SessionDetail = {
  session: SetupSession;
  requirements: SetupRequirements | null;
  proposal: {
    id: string;
    version: number;
    status: string;
    workflowStage: string;
    snapshotJson: unknown;
    approvedAt: Date | null;
    approvedByUserId: string | null;
  } | null;
  actions: Array<{
    id: string;
    actionKey: string;
    actionType: string;
    status: string;
    errorMessage: string | null;
    resultJson: unknown;
    attemptCount: number;
  }>;
};

export async function loadSessionDetail(
  user: PolicyUser,
  sessionId: string,
  preferredOrganizationId?: string | null,
): Promise<{ ok: true; detail: SessionDetail } | SetupServiceFailure> {
  const access = await requireSetupAgentAccess(user, preferredOrganizationId);
  if (!access.ok) {
    return { ok: false, status: access.status, error: access.error };
  }

  const session = await getSetupSessionForOrg(sessionId, access.organizationId);
  if (!session) {
    return { ok: false, status: 404, error: "Setup session not found." };
  }

  const proposal = session.activeProposalId
    ? await prisma.setupProposal.findFirst({
        where: {
          id: session.activeProposalId,
          sessionId: session.id,
          organizationId: access.organizationId,
        },
      })
    : await prisma.setupProposal.findFirst({
        where: { sessionId: session.id },
        orderBy: { version: "desc" },
      });

  const actions = proposal
    ? await prisma.setupActionLog.findMany({
        where: { proposalId: proposal.id, organizationId: access.organizationId },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          actionKey: true,
          actionType: true,
          status: true,
          errorMessage: true,
          resultJson: true,
          attemptCount: true,
        },
      })
    : [];

  return {
    ok: true,
    detail: {
      session,
      requirements: parseRequirements(session.requirementsJson),
      proposal: proposal
        ? {
            id: proposal.id,
            version: proposal.version,
            status: proposal.status,
            workflowStage: proposal.workflowStage,
            snapshotJson: proposal.snapshotJson,
            approvedAt: proposal.approvedAt,
            approvedByUserId: proposal.approvedByUserId,
          }
        : null,
      actions,
    },
  };
}
