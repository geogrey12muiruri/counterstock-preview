# Setup Agent — Phased Implementation Roadmap

## Sequence recommendation

Follow Phases 1→4 **before** Phase 5 (AI). Repository evidence: checklist, store create, import, opening stock, and POS already exist; **session/approval/audit do not**. Shipping AI first would attach a probabilistic layer to an incomplete control plane.

WhatsApp remains **Phase 6** only.

### Smallest useful first release (MVP)

**Phase 1 + thin Phase 2:** persistent session, deterministic discovery questionnaire, plan/proposal preview, customer approve → `createStore` (and entitlement messaging), progress mirrored from `getStoreSetupChecklist`. No AI. No WhatsApp. Assign-staff optional if seats allow.

---

## Phase 1 — Onboarding foundation

| | |
|--|--|
| **Scope** | `SetupSession` (+ messages/proposals), state machine, deterministic discovery, progress UI, approval UX without side-effects beyond saving proposals |
| **Dependencies** | Auth, org membership |
| **Reuse** | `getStoreSetupChecklist`, `onboarding-eligibility`, billing plan display |
| **New** | Prisma models, `server/setup-agent/*` orchestrator (noop AI), UI under workspace/onboarding, APIs listed in doc 02 |
| **Likely files** | `prisma/schema.prisma`, `server/setup-agent/**`, `app/api/setup-agent/**`, `app/workspace/setup-agent/**` or `app/onboarding/**` |
| **DB** | SetupSession, SetupMessage, SetupProposal (no ActionLog yet if no writes — prefer add ActionLog early empty) |
| **Security** | OWNER/ADMIN only; org scoping |
| **Tests** | State transitions; resume; reject proposal; concurrent session policy |
| **Acceptance** | User can start/resume session, answer discovery, see proposed store count vs Free limit, approve proposal that is **stored** not executed (or execute only if Phase 1+2 combined) |
| **Risks** | Over-building chat UI; prefer form+summary if faster |

---

## Phase 2 — Controlled configuration execution

| | |
|--|--|
| **Scope** | ActionExecutor + SetupActionLog; `createStore`, warehouse extras, `assignStaff` (email lookup), entitlement checks, audit |
| **Dependencies** | Phase 1 |
| **Reuse** | `createStoreForOrganization`, `assignStoreMember`, `checkEntitlement`, billing checkout link |
| **New** | Idempotency, sequential proposal execution, upgrade CTA when Free blocks store #2 |
| **Likely files** | `server/setup-agent/action-executor.ts`, tenancy services (call only), billing UI link |
| **DB** | SetupActionLog; indexes on idempotencyKey |
| **Security** | No subscription mutation; no role escalation to OWNER; approval required |
| **Tests** | Free limit fail-closed; replay safe; ADMIN can execute; OPERATOR denied |
| **Acceptance** | Approved multi-store proposal creates stores+Main warehouses within plan; seat assign works for registered users |
| **Risks** | Invite-token expectation mismatch — document assign-only until invite feature |

**Invite tokens:** separate small feature if product requires email invite before register; not blocking assign-based MVP.

---

## Phase 3 — Catalogue and inventory onboarding

| | |
|--|--|
| **Scope** | Upload → validateProductImport → approve → importProducts; price validate/save; opening stock validate/record |
| **Dependencies** | Phase 2; active product lifecycle rules |
| **Reuse** | `product-import-service` (500 row / 60s), pricing APIs, `initializeOpeningStock`, mapping profiles |
| **New** | Proposal packaging for import batches; chunk UX for >500 rows; clearer activate-before-stock messaging |
| **Likely files** | catalogue import routes (wrap), setup-agent actions, ProductHub patterns |
| **DB** | Optional SetupUpload metadata |
| **Security** | File size/row caps; approval for all writes; idempotent import keys |
| **Tests** | Draft vs active stock_in; duplicate opening stock; import validation errors surface in session |
| **Acceptance** | Customer can import ≤500 SKUs, set prices, record opening stock with approvals |
| **Risks** | Timeout on large files — stay within existing caps; no new queue unless forced |

---

## Phase 4 — Operational verification

| | |
|--|--|
| **Scope** | `runSetupHealthCheck`: checklist green, warehouse present, ≥1 active product with stock, optional guided POS test |
| **Dependencies** | Phase 3 |
| **Reuse** | Checklist, inventory queries, `completePosSale` (opt-in) |
| **New** | Completion criteria; support recovery copy; mark session COMPLETED |
| **Security** | Live POS sale consumes stock — explicit confirm; prefer read-only checks default |
| **Tests** | Complete blocked if Free mid-setup inconsistency; health check tenant-safe |
| **Acceptance** | Session completes only when criteria met or owner overrides with logged reason |
| **Risks** | Fake “complete” without stock — define required vs optional criteria with product |

---

## Phase 5 — AI integration

| | |
|--|--|
| **Scope** | `OpenAISetupAIProvider`, structured interpret, optional CSV mapping assist, clarification, metering |
| **Dependencies** | Phases 1–4 stable; env `OPENAI_API_KEY`; consent toggle |
| **Reuse** | Entire orchestrator; Zod validation |
| **New** | Provider package dep, budgets, fallback noop |
| **Security** | Prompt injection defenses; no secrets in prompts; tool args cannot execute |
| **Tests** | Invalid model JSON; timeout fallback; budget exceeded |
| **Acceptance** | AI off = full setup still possible; AI on reduces form friction without changing authz |
| **Risks** | Cost spikes — enforce budgets from day one |

---

## Phase 6 — WhatsApp extension

| | |
|--|--|
| **Scope** | Official Cloud API, webhooks, phone binding, shared sessions, message cost controls |
| **Dependencies** | Phase 1–5; Meta WABA; legal/consent |
| **Reuse** | Orchestrator + ActionExecutor |
| **New** | WhatsApp adapter only |
| **Acceptance** | Same approvals; identity verified before mutations |
| **Out of scope until authorized** | Any webhook code in earlier phases |

---

## Deliverable J — Decisions and unresolved questions

### Confirmed facts (code)

- Free: 1 store, 2 seats; paid unlimited.  
- Register creates org + free subscription; store is separate step.  
- No invite tokens; assign by email after register.  
- No AuditLog; checklist not persisted.  
- Import max 500 rows / 60s.  
- Active-only stock_in / inventory ops listing.  
- No OpenAI dependency today.

### Recommendations

- Persist setup sessions before AI.  
- ActionExecutor wrapping existing services.  
- Default AI model gpt-4o-mini with budgets.  
- Channel-agnostic orchestrator for future WhatsApp.  
- MVP = Phase 1 + store create execution.

### Assumptions (need validation)

- One active setup session per organization is enough.  
- OWNER/ADMIN (not OPERATOR) drive setup.  
- AI processing disclosure is acceptable for KE SMEs.  
- 500-row import batches suffice for first customers.

### Unresolved product questions

1. Multi-org per user — in or out of Setup Agent?  
2. Must staff invite be email-link, or is assign-after-register OK for v1?  
3. Required vs optional completion criteria (must POS sale fire?).  
4. Who pays AI cost — included in plan or metered add-on?  
5. Retention period for chat transcripts / uploads.  
6. Can OPERATOR view setup progress read-only?  
7. Upgrade mid-setup: block progress or allow soft “continue on Free with 1 store”?  
8. Brand/support contact when `NEEDS_ATTENTION` persists?
