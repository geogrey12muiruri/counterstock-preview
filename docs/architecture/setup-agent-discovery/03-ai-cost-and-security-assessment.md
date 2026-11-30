# Setup Agent — AI, Cost, Security & WhatsApp (Future)

Date checked for OpenAI list prices: **2026-11-05** (official OpenAI API pricing pages via web search). Distinguish published list prices from usage estimates.

---

## Deliverable F — AI and cost assessment

### What needs AI vs deterministic

| Operation | AI? | Reason |
|-----------|-----|--------|
| Stage routing / required fields | Deterministic | Rules from profile + checklist |
| Plan limit checks | Deterministic | `PLAN_ENTITLEMENTS` |
| Extract shop count / structure from free text | Optional AI | Forms work without AI |
| Map messy CSV columns → import schema | Optional AI | Existing mapping profiles + preview |
| Clarify validation errors in plain language | Optional AI | Fallback: show Zod/import errors |
| Execute mutations | Never AI | ActionExecutor only |

### Provider abstraction

`SetupAIProvider` outside domain services. Initial candidate: OpenAI API with **structured outputs** (JSON schema) and optional tool definitions that emit proposal drafts only.

Do not couple to ChatGPT product UI or assume identical models.

### Published API prices (list)

Approximate OpenAI API rates (USD per 1M tokens), checked ~2026-11-05:

| Model | Input | Output | Fit |
|-------|-------|--------|-----|
| **gpt-4o-mini** | ~$0.15 | ~$0.60 | Economical structured extraction / Q&A |
| **gpt-4o** | ~$2.50 | ~$10.00 | Higher-capability clarification / messy imports |

Confirm live rates in OpenAI dashboard before budgeting; prices change.

### Token assumptions (estimates — not measured)

Per onboarding journey (single org, 1–3 stores, catalogue assist):

| Component | Economical (4o-mini) | Higher (4o) |
|-----------|----------------------|-------------|
| Discovery turns (8–15) | ~8k in / 3k out | same tokens |
| CSV mapping assist (1–2) | ~6k in / 2k out | same |
| Error clarification (0–5) | ~4k in / 2k out | same |
| **Total / session** | **~18k in / ~7k out** | same volume |

### Cost scenarios (estimates)

Using published rates × assumptions above:

**Economical (gpt-4o-mini):**  
`(18k/1e6)*0.15 + (7k/1e6)*0.60 ≈ $0.0027 + $0.0042 ≈ **~$0.007 / session**`

| Sessions/mo | Est. AI cost |
|-------------|--------------|
| 20 | ~$0.14 |
| 100 | ~$0.70 |
| 500 | ~$3.50 |

**Higher-capability (gpt-4o):**  
`(18k/1e6)*2.50 + (7k/1e6)*10 ≈ $0.045 + $0.07 ≈ **~$0.12 / session**`

| Sessions/mo | Est. AI cost |
|-------------|--------------|
| 20 | ~$2.40 |
| 100 | ~$12 |
| 500 | ~$60 |

Assumptions: average journey length above; no vision models; CSV text truncated; no fine-tuning. Heavy spreadsheet paste or retry loops can 5–10× tokens — enforce budgets.

### Infrastructure cost (marginal)

| Resource | Need for Phases 1–4 | Notes |
|----------|---------------------|-------|
| Vercel | Existing | Import routes already `maxDuration=60`; keep AI calls short or stream |
| Postgres | New setup tables | Small row volume vs inventory |
| File storage | Prefer parse-in-request v1 | Avoid new S3 unless multi-chunk async imports |
| Background jobs | Not required for MVP | Chunked sync import reuse |
| Webhooks | Stripe already | WhatsApp later |
| Logging | SetupActionLog + existing | Avoid shipping PII to external log sinks |

Do not add queue/infra until import volume exceeds 500-row / 60s constraint for real customers.

### Cost controls

1. Per-session token budget (e.g. 50k in + 20k out) → fall back to forms.  
2. Per-org monthly AI call / token caps.  
3. Default model: mini; escalate to 4o only for failed structured parse.  
4. Max turns / max onboarding duration (`expiresAt`).  
5. Retry limit 2 on provider errors; then deterministic path.  
6. Meter `tokenUsageIn/Out` on `SetupSession`.  
7. Strip unnecessary PII from prompts (names optional; never passwords, cookies, card data).  
8. Cache repeated system prompts / schema fragments.

---

## Deliverable G — Security and reliability

### Threat matrix

| Threat | Existing protection | Gap | Recommendation |
|--------|---------------------|-----|----------------|
| Cross-tenant session access | Org membership checks on APIs | New routes must repeat pattern | Always resolve session → org; deny if not OWNER/ADMIN |
| Unauthorized store create | `checkEntitlement` + role | Agent bypass risk | Actions only through executor + same services |
| Unauthorized invites / assign | OWNER/ADMIN for assign | No invite tokens yet | Same authz; never auto-OWNER |
| Role escalation | Role enums | AI may suggest ADMIN | Proposal shows role; approve required; server validates |
| Subscription bypass | Entitlements | Proposal might ignore Free limit | Rules engine pre-check; fail closed |
| Duplicate import / stock | Import + opening uniqueness | Replay approve | Idempotency keys + action log |
| Concurrent sessions | None | Race | Unique active session / lock status |
| Partial multi-action | Domain tx per call | Mid-proposal fail | Sequential + resume |
| Malicious CSV | Import validation | Formula / huge files | Row cap, size cap, text-only parse |
| Prompt injection | N/A | User/CSV text | Treat as untrusted data; structured out + Zod; never execute tool args blindly |
| AI data exposure | N/A | Third-party processing | Minimize fields; disclosure/consent; no secrets |
| Untrusted tool args | N/A | Model hallucinated ids | Re-bind ids from session/org server-side |
| Audit incompleteness | No AuditLog | — | SetupActionLog required before write actions |
| Billing auto-change | Checkout requires user | — | Forbid Stripe mutation from agent |

### Auto vs confirmation

| May auto (read / validate) | Requires explicit approval |
|----------------------------|----------------------------|
| Next question, checklist refresh | Create store / warehouse |
| Import / price / stock **preview** | Import commit, price save, opening stock |
| Health-check reads | Assign staff / role changes |
| | Any billing checkout initiation |
| | POS live sale smoke test (if offered) |

### Must never (agent alone)

- Upgrade/downgrade subscription or alter billing  
- Grant OWNER / platform roles  
- Change inventory balances without approval  
- Destructive deletes of catalogue/stores  
- Financial commitments beyond preview  

### Reliability tests (recommended)

- Entitlement: Free org cannot create store #2 via approved action  
- Idempotent replay of `createStore` / `recordOpeningStock`  
- Concurrent approve → single execution  
- AI returns invalid JSON → Zod fail → deterministic fallback  
- AI suggests foreign `organizationId` → rejected  
- Provider timeout → session continues without AI  
- OPERATOR cannot approve setup mutations  

### Prompt / data hygiene

- Allowlist fields sent to model (stage, non-secret profile, error codes, truncated CSV headers + sample rows).  
- Separate system instructions from user content delimiters.  
- Validate all model output with Zod schemas matching action drafts.  
- Log model request ids, not full prompts containing customer spreadsheets, in production if retention risk.

### Consent / privacy

Recommend product disclosure that onboarding chat/snippets may be processed by a third-party AI when AI assist is enabled; toggle `aiEnabled` on session; off = forms only.

---

## WhatsApp — future assessment only (not in first release)

### Goal

Reuse the same `SetupOrchestrator` + sessions via a **channel adapter**; do not fork business rules.

### Platform

Meta WhatsApp Business Platform (Cloud API): webhooks for inbound messages, template messages for outbound outside 24h window, phone number ID + WABA.

### Architectural hooks to leave now

1. `ChannelAdapter` interface; session stores `lastChannel` / bindings table `SetupChannelBinding(organizationId, phoneE164, userId?, verifiedAt)`.  
2. Identity: OTP or link-code to bind WhatsApp number to authenticated CounterStock user before mutations.  
3. Same approval semantics — high-risk actions still need confirmation (dashboard deep-link or WhatsApp interactive buttons).  
4. No WhatsApp-specific tables for products/stores — only channel binding + message delivery log.  
5. Cost metering separate from AI tokens (Meta conversation / template pricing, Kenya rates vary — treat as product finance input later).  
6. Do not install WhatsApp SDKs or webhooks until Phase 6.

### Deferred concerns

- Template approval latency  
- Phone ↔ multi-org ambiguity  
- Session continuity dashboard ↔ WhatsApp  
- Consent for messaging + AI over WhatsApp  
- Delivery retries / idempotent webhook handling  

**Out of scope for Phases 1–5:** endpoints, deps, templates, Kenya tariff tables in code.
