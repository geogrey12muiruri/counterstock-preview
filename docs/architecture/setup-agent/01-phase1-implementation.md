# Setup Agent — Phase 1 Implementation

**Status:** Implemented (deterministic, no AI)  
**Branch baseline:** `main` @ `4cb0261` (pre-implementation)

## Architecture

```
UI:  app/workspace/setup + components/setup-agent/SetupAgentWizard
API: app/api/setup-agent/sessions/*
Svc: server/setup-agent/{access,session-service,proposal-service,action-executor,state-machine}
DB:  SetupSession, SetupProposal, SetupActionLog
```

Core principle: Setup Agent coordinates; existing domain services validate and mutate; customer approves consequential changes.

## Session lifecycle

| Status | Meaning |
|--------|---------|
| `COLLECTING_REQUIREMENTS` | Editing structured requirements |
| `VALIDATING` | Transient while building proposal |
| `AWAITING_APPROVAL` | Proposal snapshot ready / approved awaiting execute |
| `EXECUTING` | Exclusive lock while actions run |
| `PARTIALLY_COMPLETED` | Some actions succeeded; retry remaining |
| `COMPLETED` | All proposal actions succeeded (**configuration complete**) |
| `FAILED` | No successes / hard failure |
| `CANCELLED` | Abandoned |

**Uniqueness:** partial unique index `SetupSession_organizationId_active_key` — at most one non-`COMPLETED`/`CANCELLED` session per organization.

Editing requirements supersedes prior proposals and clears `activeProposalId` (prior approvals no longer authorize execution).

## Proposal and approval

1. `generateSetupProposal` builds an immutable `snapshotJson` (actions + blocked + billing).
2. Store limits / seat limits use `getOrganizationBilling` / plan caps — excess items go to `blocked`, not silent upgrade.
3. Approval binds `proposalId` + `version` + `approvedByUserId` + `approvedAt`.
4. Execute requires `proposal.status === "approved"` and matching active proposal.

## Action execution and idempotency

Supported actions only:

- `create_store` → `createStoreForOrganization`
- `assign_store_member` → `assignStoreMember`

Each action has `idempotencyKey = orgId:proposalId:actionKey`.

Store creates use a deterministic `code` so retries can recover a store that committed before the action log updated. Duplicate membership (`409`) is treated as success.

Execution uses compare-and-swap session status → `EXECUTING`. Concurrent execute returns `409`.

## Authorization

Every write path calls `requireSetupAgentAccess` (OWNER/ADMIN of resolved organization). Client-supplied organization IDs are membership-verified. Operators are denied.

## API

| Method | Path | Purpose |
|--------|------|---------|
| GET/POST | `/api/setup-agent/sessions` | Get active / start-or-resume |
| GET | `/api/setup-agent/sessions/:id` | Session detail |
| PATCH | `/api/setup-agent/sessions/:id/requirements` | Save requirements |
| POST | `/api/setup-agent/sessions/:id/proposal` | Generate proposal |
| POST | `/api/setup-agent/sessions/:id/approve` | Approve version |
| POST | `/api/setup-agent/sessions/:id/execute` | Execute / retry |
| POST | `/api/setup-agent/sessions/:id/cancel` | Cancel |
| GET | `/api/setup-agent/sessions/:id/actions` | Action history |

## UI

`/workspace/setup` (admin-only nav: Setup Agent). Guided form — not a chatbot.

## Explicit non-goals (Phase 1 only)

AI, WhatsApp, POS, billing upgrades, invite links.

Catalogue import, pricing, and opening stock are covered in `02-phase3-catalogue-inventory.md`.

**Operationally ready** is always `false` in API responses; **configuration complete** is set when all workflow stages finish (`workflowStage = completed`).

## Known limitations

- Organization rename is confirmation-only (no org update service).
- Staff must already be registered.
- Stale `EXECUTING` locks older than 10 minutes are reclaimed automatically on the next execute attempt.

## Future extension points

- `SetupAIProvider` beside orchestrator (do not execute from model tools).
- Channel adapters (WhatsApp) sharing the same session + ActionExecutor.
- Additional action types for catalogue / opening stock behind the same approval model.
