# Setup Agent — Coding-Agent Implementation Prompts

Use these prompts in **later** engineering sessions. **Do not execute them as part of the discovery audit.**

Shared constraints for every prompt:

- Do not reset/stash/clean the working tree; preserve unrelated user work.  
- Do not switch branches unless the user explicitly asks.  
- Do not commit or push unless the user explicitly asks.  
- Do not deploy unless separately authorized.  
- Do not expose secrets.  
- Prefer wrapping existing `server/*` services; no duplicate tenancy/billing logic.  
- Add tests; deliver a short completion report (files changed, how to verify, residual risks).  
- No WhatsApp code until Phase 6 prompt.  
- No AI provider dependency until Phase 5 prompt.

Architecture reference: `docs/architecture/setup-agent-discovery/01`–`04`.

---

## Prompt — Phase 1: Onboarding foundation

```
You are implementing Phase 1 of the CounterStock Setup Agent only.

Prerequisites: Read docs/architecture/setup-agent-discovery/01-existing-architecture-assessment.md and 02-setup-agent-technical-architecture.md.

Exact scope:
- Add Prisma models for SetupSession, SetupMessage, SetupProposal (and SetupActionLog stub if useful), with organization tenancy and status enum matching the documented state machine.
- Implement server/setup-agent orchestrator with NoopSetupAIProvider (deterministic questions only).
- Implement App Router APIs under app/api/setup-agent/* for start/resume, messages, latest proposal, reject, cancel (no mutation actions yet OR only persist approved proposals without executing domain writes — document which).
- Add a minimal authenticated OWNER/ADMIN UI to run discovery and view progress (reuse getStoreSetupChecklist as a signal).
- Zod validation on all inputs; org-scoped authorization.

Prohibit:
- OpenAI or any AI SDK
- WhatsApp
- Stripe auto-upgrade
- Refactors unrelated to setup-agent
- Changing existing register/store create behaviour except calling checklist read APIs

Require:
- Unit/integration tests for state transitions and authz denials
- Migration generated and documented; do not deploy
- Completion report

Preserve uncommitted work outside this scope.
```

---

## Prompt — Phase 2: Controlled configuration execution

```
You are implementing Phase 2 of the CounterStock Setup Agent only.

Prerequisites: Phase 1 merged or available on the branch; read discovery docs 02 and 04.

Exact scope:
- Implement ControlledActionExecutor with typed actions: previewOrganizationSetup, createStore, createStockLocation (if warehouse API exists), assignStaff (wrap assignStoreMember).
- Wire proposal approve → sequential execution with idempotency keys and SetupActionLog.
- Surface Free plan store/seat limits via checkEntitlement; on failure set NEEDS_ATTENTION and link to existing billing checkout (do not charge).
- Authorization: OWNER/ADMIN only for mutations.

Prohibit:
- invite-token email system unless explicitly expanded by user
- AI / WhatsApp
- Silent subscription changes
- Reimplementing createStore logic inline

Require:
- Tests: Free cannot create 2nd store; replay idempotent; OPERATOR forbidden
- Completion report

Preserve uncommitted work outside this scope. No deploy unless authorized.
```

---

## Prompt — Phase 3: Catalogue and inventory onboarding

```
You are implementing Phase 3 of the CounterStock Setup Agent only.

Prerequisites: Phases 1–2; discovery docs on import caps and active-product stock rules.

Exact scope:
- Actions: validateProductImport, importProducts, validateStorePrices, saveStorePrices, validateOpeningStock, recordOpeningStock — wrapping product-import-service, pricing APIs, initializeOpeningStock.
- Respect MAX_IMPORT_ROWS=500 and maxDuration=60; UX for chunking if needed.
- All write actions require approved proposal; log SetupActionLog.
- Ensure drafts cannot stock_in (existing commitment gate).

Prohibit:
- New object storage / job queue unless proven necessary and approved
- AI column mapping (Phase 5)
- WhatsApp
- Unrelated catalogue refactors

Require:
- Tests for validation failures, duplicate opening stock, approval gating
- Completion report

Preserve uncommitted work. No deploy unless authorized.
```

---

## Prompt — Phase 4: Operational verification

```
You are implementing Phase 4 of the CounterStock Setup Agent only.

Exact scope:
- runSetupHealthCheck action: verify checklist signals (warehouse, active products, stock, team as product-defined).
- Define completion criteria; transition session to COMPLETED.
- Optional opt-in POS smoke test wrapping completePosSale — default OFF; requires extra confirmation and documents stock consumption.
- Recovery copy for NEEDS_ATTENTION.

Prohibit:
- Auto POS sales without confirm
- AI / WhatsApp
- Billing changes

Require:
- Tests for complete blocked when criteria unmet
- Completion report
```

---

## Prompt — Phase 5: AI integration

```
You are implementing Phase 5 of the CounterStock Setup Agent only.

Exact scope:
- Add SetupAIProvider interface; OpenAISetupAIProvider with structured outputs; keep Noop fallback.
- Use AI only for interpretation / clarification / optional CSV mapping suggestions — never for execution.
- Validate all model output with Zod; re-bind entity ids server-side.
- Token budgets and metering on SetupSession; env-based API key; aiEnabled toggle.
- Minimize PII in prompts; never send passwords, tokens, or payment data.

Prohibit:
- Letting tool calls invoke ActionExecutor directly
- WhatsApp
- Unrelated dependency upgrades

Require:
- Tests for invalid JSON, timeout fallback, budget exceeded
- Cost control config documented
- Completion report with sample token usage if measurable in tests/mocks
```

---

## Prompt — Phase 6: WhatsApp extension (future)

```
You are implementing Phase 6 only after product/legal approval.

Exact scope:
- WhatsApp Business Cloud API channel adapter into existing SetupOrchestrator.
- Webhook verification, phone binding with identity proof, shared SetupSession continuity.
- Template/outbound rules; delivery idempotency; messaging cost metering hooks.
- Same approval rules as dashboard for consequential actions.

Prohibit:
- Forking business rules into WhatsApp-specific services
- Weakening authz for chat channel
- Deploying without separate authorization

Require:
- Security tests for unbound numbers and cross-tenant binding
- Completion report

Do not implement this phase in the same session as Phases 1–5 unless explicitly ordered.
```
