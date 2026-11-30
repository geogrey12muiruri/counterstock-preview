-- CreateEnum
CREATE TYPE "SetupSessionStatus" AS ENUM (
  'NOT_STARTED',
  'COLLECTING_REQUIREMENTS',
  'VALIDATING',
  'PROPOSAL_READY',
  'AWAITING_APPROVAL',
  'EXECUTING',
  'PARTIALLY_COMPLETED',
  'COMPLETED',
  'FAILED',
  'CANCELLED'
);

-- CreateEnum
CREATE TYPE "SetupProposalStatus" AS ENUM (
  'draft',
  'awaiting_approval',
  'approved',
  'rejected',
  'superseded'
);

-- CreateEnum
CREATE TYPE "SetupWorkflowStage" AS ENUM (
  'org_structure',
  'catalogue',
  'pricing',
  'opening_stock',
  'completed'
);

-- CreateEnum
CREATE TYPE "SetupActionType" AS ENUM (
  'create_store',
  'assign_store_member',
  'import_products',
  'set_store_sku_price',
  'record_opening_stock'
);

-- CreateEnum
CREATE TYPE "SetupActionStatus" AS ENUM (
  'pending',
  'running',
  'succeeded',
  'failed',
  'skipped'
);

-- CreateTable
CREATE TABLE "SetupSession" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "status" "SetupSessionStatus" NOT NULL DEFAULT 'COLLECTING_REQUIREMENTS',
    "workflowStage" "SetupWorkflowStage" NOT NULL DEFAULT 'org_structure',
    "requirementsJson" JSONB,
    "activeProposalId" TEXT,
    "executionLockAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SetupSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SetupProposal" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "workflowStage" "SetupWorkflowStage" NOT NULL DEFAULT 'org_structure',
    "status" "SetupProposalStatus" NOT NULL DEFAULT 'draft',
    "snapshotJson" JSONB NOT NULL,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SetupProposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SetupActionLog" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "proposalId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actionKey" TEXT NOT NULL,
    "actionType" "SetupActionType" NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "inputJson" JSONB NOT NULL,
    "status" "SetupActionStatus" NOT NULL DEFAULT 'pending',
    "resultJson" JSONB,
    "errorMessage" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "actorUserId" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SetupActionLog_pkey" PRIMARY KEY ("id")
);

-- Indexes
CREATE INDEX "SetupSession_organizationId_status_idx" ON "SetupSession"("organizationId", "status");
CREATE INDEX "SetupSession_createdByUserId_idx" ON "SetupSession"("createdByUserId");

-- One active setup session per organization (completed/cancelled excluded).
CREATE UNIQUE INDEX "SetupSession_organizationId_active_key"
  ON "SetupSession"("organizationId")
  WHERE "status" NOT IN ('COMPLETED', 'CANCELLED');

CREATE UNIQUE INDEX "SetupProposal_sessionId_version_key" ON "SetupProposal"("sessionId", "version");
CREATE INDEX "SetupProposal_organizationId_idx" ON "SetupProposal"("organizationId");
CREATE INDEX "SetupProposal_sessionId_status_idx" ON "SetupProposal"("sessionId", "status");
CREATE INDEX "SetupProposal_sessionId_workflowStage_idx" ON "SetupProposal"("sessionId", "workflowStage");

CREATE UNIQUE INDEX "SetupActionLog_organizationId_idempotencyKey_key" ON "SetupActionLog"("organizationId", "idempotencyKey");
CREATE UNIQUE INDEX "SetupActionLog_proposalId_actionKey_key" ON "SetupActionLog"("proposalId", "actionKey");
CREATE INDEX "SetupActionLog_sessionId_status_idx" ON "SetupActionLog"("sessionId", "status");
CREATE INDEX "SetupActionLog_organizationId_idx" ON "SetupActionLog"("organizationId");

-- Foreign keys
ALTER TABLE "SetupSession" ADD CONSTRAINT "SetupSession_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SetupSession" ADD CONSTRAINT "SetupSession_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SetupProposal" ADD CONSTRAINT "SetupProposal_sessionId_fkey"
  FOREIGN KEY ("sessionId") REFERENCES "SetupSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SetupProposal" ADD CONSTRAINT "SetupProposal_approvedByUserId_fkey"
  FOREIGN KEY ("approvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "SetupActionLog" ADD CONSTRAINT "SetupActionLog_sessionId_fkey"
  FOREIGN KEY ("sessionId") REFERENCES "SetupSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SetupActionLog" ADD CONSTRAINT "SetupActionLog_proposalId_fkey"
  FOREIGN KEY ("proposalId") REFERENCES "SetupProposal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SetupActionLog" ADD CONSTRAINT "SetupActionLog_actorUserId_fkey"
  FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
