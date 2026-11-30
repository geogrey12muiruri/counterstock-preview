import type { SetupSessionStatus, SetupWorkflowStage } from "@prisma/client";

/** Stale EXECUTING locks older than this may be reclaimed safely. */
export const EXECUTION_LOCK_TTL_MS = 10 * 60 * 1000;

const TERMINAL: ReadonlySet<SetupSessionStatus> = new Set([
  "COMPLETED",
  "CANCELLED",
]);

/**
 * Statuses that may receive requirement edits for the current workflow stage.
 * PARTIALLY_COMPLETED / FAILED keep the approved proposal for safe retry.
 */
const EDITABLE: ReadonlySet<SetupSessionStatus> = new Set([
  "NOT_STARTED",
  "COLLECTING_REQUIREMENTS",
  "VALIDATING",
  "PROPOSAL_READY",
  "AWAITING_APPROVAL",
]);

const CANCELLABLE: ReadonlySet<SetupSessionStatus> = new Set([
  "NOT_STARTED",
  "COLLECTING_REQUIREMENTS",
  "VALIDATING",
  "PROPOSAL_READY",
  "AWAITING_APPROVAL",
  "PARTIALLY_COMPLETED",
  "FAILED",
]);

const EXECUTABLE: ReadonlySet<SetupSessionStatus> = new Set([
  "AWAITING_APPROVAL",
  "PARTIALLY_COMPLETED",
  "FAILED",
]);

export function isTerminalSetupStatus(status: SetupSessionStatus): boolean {
  return TERMINAL.has(status);
}

export function canEditRequirements(status: SetupSessionStatus): boolean {
  return EDITABLE.has(status) && status !== "EXECUTING";
}

export function canCancelSetupSession(status: SetupSessionStatus): boolean {
  return CANCELLABLE.has(status);
}

export function canGenerateProposal(status: SetupSessionStatus): boolean {
  return (
    status === "COLLECTING_REQUIREMENTS" ||
    status === "VALIDATING" ||
    status === "PROPOSAL_READY" ||
    status === "AWAITING_APPROVAL"
  );
}

export function canApproveProposal(status: SetupSessionStatus): boolean {
  return status === "AWAITING_APPROVAL" || status === "PROPOSAL_READY";
}

export function canExecuteApproved(status: SetupSessionStatus): boolean {
  return EXECUTABLE.has(status);
}

/** Skip current stage only while collecting / after proposal with no pending execute. */
export function canSkipWorkflowStage(
  status: SetupSessionStatus,
  stage: SetupWorkflowStage,
): boolean {
  if (stage === "completed" || stage === "org_structure") return false;
  return (
    status === "COLLECTING_REQUIREMENTS" ||
    status === "PROPOSAL_READY" ||
    status === "AWAITING_APPROVAL"
  );
}

export function assertTransition(
  from: SetupSessionStatus,
  to: SetupSessionStatus,
): { ok: true } | { ok: false; error: string } {
  if (from === to) return { ok: true };
  if (isTerminalSetupStatus(from)) {
    return { ok: false, error: `Session is ${from} and cannot change.` };
  }
  if (from === "EXECUTING" && to === "EXECUTING") {
    return { ok: false, error: "Execution is already in progress." };
  }
  return { ok: true };
}
