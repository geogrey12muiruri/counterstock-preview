# Setup Agent — Technical Architecture

**Principle:** AI interprets → CounterStock validates → Customer approves → CounterStock executes.  
AI is optional enhancement; deterministic workflow must work when the provider is down.

---

## Deliverable B — Component architecture

```mermaid
flowchart TB
  UI[Setup Assistant UI<br/>app/workspace/setup-agent]
  API[Setup Agent API<br/>app/api/setup-agent/*]
  Orch[SetupOrchestrator<br/>server/setup-agent]
  Rules[BusinessRulesEngine]
  Actions[ControlledActionExecutor]
  AI[SetupAIProvider]
  Dom[Existing domain services<br/>tenancy catalogue inventory pos billing]
  DB[(PostgreSQL<br/>SetupSession + ActionLog)]

  UI --> API
  API --> Orch
  Orch --> Rules
  Orch --> AI
  Orch --> Actions
  Actions --> Dom
  Orch --> DB
  Actions --> DB
  Dom --> DB
```

### Responsibilities

| Component | Owns | Must not own |
|-----------|------|--------------|
| **Setup Assistant UI** | Chat/progress, proposal review, file upload UX, approve/reject | Direct Prisma writes |
| **API routes** | Auth, org/store context, input Zod, rate limits | Business rules duplication |
| **SetupOrchestrator** | Session state machine, next-step selection, proposal assembly | Unrestricted DB / Stripe side-effects without Actions |
| **BusinessRulesEngine** | Plan limits, structure rules, import/stock validation orchestration | LLM calls |
| **ControlledActionExecutor** | Idempotent typed ops, audit rows, calling domain services | Prompt interpretation |
| **SetupAIProvider** | Structured interpretation / clarification | Authz, tenancy, mutations |

Suggested modules:

```
server/setup-agent/
  orchestrator.ts
  state-machine.ts
  rules-engine.ts
  action-executor.ts
  action-types.ts
  proposals.ts
  ai/
    provider.ts          # interface
    openai-provider.ts   # Phase 5
    noop-provider.ts     # deterministic fallback
app/api/setup-agent/
  sessions/route.ts
  sessions/[id]/route.ts
  sessions/[id]/messages/route.ts
  sessions/[id]/proposals/[proposalId]/approve/route.ts
  sessions/[id]/actions/route.ts
  sessions/[id]/uploads/route.ts
  sessions/[id]/health-check/route.ts
app/workspace/setup-agent/page.tsx   # or under onboarding/
```

---

## Request / execution flow

```mermaid
sequenceDiagram
  participant U as Customer
  participant UI as Setup UI
  participant O as Orchestrator
  participant AI as SetupAIProvider
  participant R as RulesEngine
  participant E as ActionExecutor
  participant S as Domain services

  U->>UI: Answer / upload / approve
  UI->>O: POST message or approve
  alt AI available and needed
    O->>AI: Interpret (sanitized context)
    AI-->>O: Structured intent + gaps
  else AI down
    O->>O: Deterministic next question / form
  end
  O->>R: Validate against plans + domain
  R-->>O: OK / errors / required plan
  O-->>UI: Questions or Proposal (preview)
  U->>UI: Approve proposal
  UI->>E: Execute approved action ids
  E->>S: createStore / import / openingStock / ...
  S-->>E: Result
  E-->>O: Audit + session progress
  O-->>UI: Updated checklist / next stage
```

---

## State machine

```mermaid
stateDiagram-v2
  [*] --> NOT_STARTED
  NOT_STARTED --> IN_PROGRESS: startSession
  IN_PROGRESS --> AWAITING_APPROVAL: proposalReady
  AWAITING_APPROVAL --> EXECUTING: customerApprove
  AWAITING_APPROVAL --> IN_PROGRESS: customerReject / revise
  EXECUTING --> IN_PROGRESS: successPartialContinue
  EXECUTING --> NEEDS_ATTENTION: validationOrPartialFail
  EXECUTING --> COMPLETED: allRequiredDone
  NEEDS_ATTENTION --> IN_PROGRESS: customerFix
  NEEDS_ATTENTION --> AWAITING_APPROVAL: rePropose
  IN_PROGRESS --> CANCELLED: cancel
  AWAITING_APPROVAL --> CANCELLED: cancel
  COMPLETED --> [*]
  CANCELLED --> [*]
```

| State | Meaning |
|-------|---------|
| `NOT_STARTED` | No session row (or empty shell) |
| `IN_PROGRESS` | Collecting answers; no pending approval |
| `AWAITING_APPROVAL` | Proposal frozen; mutations blocked until approve/reject |
| `EXECUTING` | Idempotent actions running (short-lived; request or sequential) |
| `NEEDS_ATTENTION` | Failed validation / entitlement / partial import |
| `COMPLETED` | Health check passed or customer marked done |
| `CANCELLED` | Abandoned; no further auto-exec |

**Recovery:** Partial failures leave completed action ids in `SetupActionLog` with `status=succeeded`; retries skip succeeded idempotency keys. Failed actions stay `failed` with error payload; re-approval required for inventory-affecting retries.

**Concurrency:** Unique active session per `(organizationId)` (or per org+store for store-scoped catalogue phases). Reject second concurrent `EXECUTING` with 409.

---

## Deliverable C — Reuse matrix

| Capability | Existing implementation | Reuse or extension | Required work | Evidence |
|---|---|---|---|---|
| Create organization | `registerUser` creates org + OWNER + free sub | Reuse at signup; agent rarely creates second org | Multi-org product decision if ever needed | `auth-service.ts` |
| Create store | `createStoreForOrganization` | Reuse via action | Wrap with proposal + entitlement messaging | `store-service.ts` |
| Default warehouse | Auto `Main warehouse` on store create | Reuse | Extra warehouses = new createWarehouse calls | same |
| Plan limits | `PLAN_ENTITLEMENTS` + `checkEntitlement` | Reuse | Surface upgrade path in proposals | `plans.ts`, `entitlements.ts` |
| Assign staff to store | `assignStoreMember` | Reuse | Invite-token flow missing | `store-member-service.ts` |
| Org roles | OWNER/ADMIN/OPERATOR | Reuse | Agent must not elevate to OWNER without owner approval | `organization-permissions.ts` |
| Setup checklist | `getStoreSetupChecklist` | Reuse as progress signal | Persist session separately | `setup-checklist.ts` |
| First product path | `first-product.ts` | Optional reuse for single-SKU | Prefer import for catalogue phase | `server/onboarding/first-product.ts` |
| Product create | `createProduct` | Reuse | Batch via import preferred | catalogue services |
| Product import | `product-import-service` | Reuse | Chunking >500 rows; AI mapping assist later | `MAX_IMPORT_ROWS=500` |
| Store prices | Pricing APIs + `StoreSkuSellPrice` | Reuse | Validate proposal rows before write | `app/api/pricing` |
| Opening stock | `initializeOpeningStock` | Reuse | Approval mandatory; once-per warehouse×SKU | inventory commands |
| POS smoke test | `completePosSale` | Reuse carefully | Prefer dry health checks; real sale needs inventory | POS services |
| Billing upgrade | Stripe checkout | Reuse redirect | Never auto-upgrade | `app/api/billing/checkout` |
| Email | Resend helpers | Extend for invites later | New templates | `server/email` |
| Audit | None product-wide | New | `SetupActionLog` minimum | schema |
| AI | None | New | Provider abstraction Phase 5 | — |
| WhatsApp | None | Future adapter | Shared orchestrator I/O | — |

---

## Deliverable D — Conceptual Prisma models

**Do not migrate in this discovery.** Conceptual only.

### `SetupSession`

| Field | Notes |
|-------|-------|
| `id` | cuid |
| `organizationId` | Tenant FK; cascade with org retention policy |
| `storeId` | Optional; null during org-structure phase |
| `createdByUserId` | Actor |
| `status` | Enum matching state machine |
| `stage` | e.g. `discovery` \| `plan` \| `org_structure` \| `staff` \| `catalogue` \| `pricing` \| `opening_stock` \| `verify` |
| `profileJson` | Collected answers (business shape, shop count, etc.) — no passwords |
| `aiEnabled` | bool |
| `tokenUsageIn` / `tokenUsageOut` | Cost control |
| `expiresAt` | Max onboarding duration |
| `completedAt` / `cancelledAt` | |
| timestamps | |

**Unique:** at most one non-terminal session per org (partial unique index on `organizationId` where status not in COMPLETED/CANCELLED) — product decision.

### `SetupMessage` (conversation / form steps)

`sessionId`, `role` (user\|assistant\|system), `content`, `structuredPayloadJson`, `createdAt`.  
Do not store secrets. Truncate for AI retention.

### `SetupProposal`

`sessionId`, `version`, `status` (draft\|awaiting_approval\|approved\|rejected\|superseded), `summaryJson`, `actionsJson` (typed action list), `approvedByUserId`, `approvedAt`.

### `SetupActionLog`

`sessionId`, `proposalId`, `actionType`, `idempotencyKey` (unique per org), `inputHash`, `status` (pending\|succeeded\|failed\|skipped), `resultJson`, `errorCode`, `actorUserId`, `createdAt`.  
**This is the audit trail for agent executions.**

### `SetupUpload` (optional Phase 3)

`sessionId`, metadata only or short-lived blob reference; prefer parse-and-discard CSV in request for v1 if no object store.

### Tenancy & retention

- All setup tables scoped by `organizationId` (denormalize on child rows or join via session).  
- Deleting an org should cascade sessions.  
- Retention: keep action logs ≥ subscription audit needs; purge message bodies after N days optional.  
- Not a substitute for financial/inventory ledgers — those remain domain tables.

### Equivalents today

| Proposed | Existing equivalent |
|----------|---------------------|
| SetupSession | **None** (checklist is live) |
| SetupProposal | **None** |
| SetupActionLog | **None** (no AuditLog) |
| SetupUpload | Import mapping profiles only (`CatalogueImportMappingProfile`) |

---

## Deliverable E — API and service design

### Authorization baseline

All routes: authenticated user; **OWNER or ADMIN** of `organizationId` (OPERATOR may view progress if product allows — default **deny mutations** for OPERATOR). Verify store membership when `storeId` set.

### Public route handlers (App Router)

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/api/setup-agent/sessions` | Start or resume session |
| `GET` | `/api/setup-agent/sessions/current` | Active session + progress |
| `POST` | `/api/setup-agent/sessions/:id/messages` | User answer / deterministic step submit |
| `GET` | `/api/setup-agent/sessions/:id/proposals/latest` | Review proposal |
| `POST` | `/api/setup-agent/sessions/:id/proposals/:pid/approve` | Approve → enqueue execute |
| `POST` | `/api/setup-agent/sessions/:id/proposals/:pid/reject` | Reject / comment |
| `POST` | `/api/setup-agent/sessions/:id/uploads` | CSV preview (reuse import preview) |
| `POST` | `/api/setup-agent/sessions/:id/health-check` | Run verification |
| `POST` | `/api/setup-agent/sessions/:id/cancel` | Cancel |

Rate-limit AI-backed message posts via existing `RateLimitBucket` patterns if present.

### Internal typed actions (`action-types.ts`)

| Action | Reuse | Authz | Approval | Idempotency | Notes |
|--------|-------|-------|----------|-------------|-------|
| `previewOrganizationSetup` | rules only | OWNER/ADMIN | No | N/A | Read-only plan |
| `createOrganization` | N/A for self-serve | — | — | — | Org already exists post-register |
| `createStore` | `createStoreForOrganization` | OWNER/ADMIN + entitlement | **Yes** | client key | |
| `createStockLocation` | warehouse create service | OWNER/ADMIN | **Yes** | key | |
| `inviteStaff` | **Missing** — today assign only | OWNER/ADMIN + seats | **Yes** | email+store | Phase 2: assign-only; later invite |
| `assignStaff` | `assignStoreMember` | OWNER/ADMIN | **Yes** | user+store | |
| `validateProductImport` | import preview | OWNER/ADMIN | No | N/A | |
| `importProducts` | import execute | OWNER/ADMIN | **Yes** | file hash + store | Cap 500/request |
| `validateStorePrices` | pricing validation | OWNER/ADMIN | No | N/A | |
| `saveStorePrices` | pricing write | OWNER/ADMIN | **Yes** | sku+store+version | |
| `validateOpeningStock` | rules + balances | OWNER/ADMIN | No | N/A | |
| `recordOpeningStock` | `initializeOpeningStock` | OWNER/ADMIN | **Yes** | warehouse+sku | Never auto |
| `runSetupHealthCheck` | checklist + optional POS dry checks | OWNER/ADMIN | No | N/A | Destructive POS sale **opt-in** |
| `proposePlanUpgrade` | billing checkout URL | OWNER | **Yes** | — | Redirect only; no silent Stripe |

Subscription upgrade / billing mutation: **never** automatic.

### Transaction boundaries

- One domain service call ≈ one Prisma transaction (existing pattern).  
- Multi-action proposals: execute **sequentially**; stop on failure; leave succeeded actions committed.  
- Do not wrap multi-store create + import in one giant transaction (locks / timeout).

---

## AI-provider abstraction

```ts
// Conceptual — not implemented
interface SetupAIProvider {
  interpretTurn(input: {
    stage: string;
    profile: unknown;
    userMessage: string;
    allowedIntents: string[];
  }): Promise<{ intent: string; extracted: unknown; clarifyingQuestion?: string }>;
}
```

- `NoopSetupAIProvider`: returns “use next deterministic field”.  
- `OpenAISetupAIProvider`: structured outputs only; never receives cookies, password hashes, Stripe secrets.  
- Orchestrator validates AI JSON with Zod before rules engine.  
- Tool calling (if used) may only emit **proposal drafts**, never execute Actions.

---

## WhatsApp readiness (design only — see doc 03)

Keep orchestrator channel-agnostic:

```
ChannelAdapter { receive(message) → OrchestratorInput; send(OrchestratorOutput) }
DashboardAdapter | WhatsAppAdapter(future)
```

Session keyed by `organizationId` (+ optional `channelBinding`). Do not embed WhatsApp SDK in Phase 1–5 core.
