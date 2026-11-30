# Setup Agent Discovery — Existing Architecture Assessment

| Field | Value |
|-------|-------|
| **Inspected** | Branch `main` @ `4cb0261` |
| **Date** | 2026-11-05 |
| **Stack** | Next.js `^15.5.2`, React `^19.1.1`, Prisma `^6.19.0`, PostgreSQL |
| **Scope** | Read-only discovery for CounterStock Setup Agent feasibility |

Working tree at inspection: untracked `.agents/`, `.cursor/`, `.vercelignore`, `skills-lock.json` only (no application dirty files). This document does not modify application code.

---

## 1. Architecture shape

CounterStock is a **modular monolith**: Next.js App Router UI + Route Handlers calling `server/*` domain services, Prisma against a single PostgreSQL database. There is no separate microservice, job queue, or event bus in `package.json`.

| Layer | Location | Role |
|-------|----------|------|
| UI | `app/(auth)`, `app/workspace`, `app/onboarding`, `app/stores` | Authenticated screens |
| API | `app/api/**/route.ts` (~76 routes) | HTTP boundary |
| Domain | `server/{identity,tenancy,catalogue,inventory,pos,orders,purchasing,billing,onboarding,security,email}` | Business rules |
| Shared | `lib/{auth,rbac,billing,tenancy,validations,...}` | Policies, schemas |
| Persistence | `prisma/schema.prisma` | Models / enums |

Evidence: `package.json`, `prisma/schema.prisma`, `app/api/` listing, `docs/engineering/02-architecture-overview.md` (cross-checked against code).

---

## 2. Tenancy and ownership

**Organization** is the tenant and billing boundary. **Store** is the operational lens. **Warehouse** is the stock location under a store.

Verified models: `Organization`, `OrganizationMember`, `Subscription`, `Store`, `StoreMember`, `Warehouse`.

| Pattern | Evidence |
|---------|----------|
| Self-serve signup creates User + Org (OWNER) + Free `Subscription` | `server/identity/auth-service.ts` `registerUser` |
| Org status starts `pending` until email verification | same |
| Store create requires OWNER/ADMIN + `checkEntitlement(..., "create_store")` | `server/tenancy/store-service.ts` `createStoreForOrganization` |
| New store auto-creates `Main warehouse` | same |
| Free plan: `maxStores: 1`, `maxSeats: 2` | `lib/billing/plans.ts` |
| Standard/Business: unlimited stores/seats (`null`) | same |
| Seats = active `OrganizationMember` (OWNER counts); `StoreMember` ≠ seat | `server/billing/entitlements.ts`, `store-member-service.ts` |

**Implication for Setup Agent:** Multi-shop setups require a **paid plan** before creating store 2+. Agent must propose upgrade via existing billing checkout — never invent entitlement bypass.

---

## 3. Authentication and RBAC

| Concern | Implementation | Path |
|---------|----------------|------|
| Session | JWT cookie `{userId, sv}` | `lib/auth/*`, `app/api/auth/*` |
| Signup | Email/password + verification tokens | `registerUser`, `AuthToken` |
| OAuth | Google OIDC | `server/identity/oauth/*` |
| Org authority | `OrganizationMember.role`: OWNER \| ADMIN \| OPERATOR | `lib/tenancy/organization-permissions.ts` |
| Store scope | OWNER/ADMIN all stores; OPERATOR needs `StoreMember` | `server/tenancy/store-access.ts` `canInStore` |
| Permissions | Catalog/stock/pos/pricing/purchasing matrices | `permissionsForOrganizationRole` |

**Team onboarding gap (verified):** There is **no invite-token / email-invite API**. Checklist copy states teammates **register first**, then OWNER/ADMIN assigns via email lookup (`assignStoreMember` → 404 if no account). Email sending exists for auth (`server/email/*`, Resend) but not for staff invites.

**OPERATOR note:** Broad permissions include stock write, pricing write, purchasing, POS — no cashier-only role (`docs/engineering/01-system-brief.md` aligned with `OPERATOR_PERMISSIONS`).

---

## 4. Existing onboarding (non-AI)

| Piece | Behaviour | Evidence |
|-------|-----------|----------|
| Org-level eligibility | Derived live: needsLocation → needsProduct → complete | `server/onboarding/onboarding-eligibility.ts` |
| Route gates | Redirect unauthenticated / incomplete | `server/onboarding/onboarding-routes.ts` |
| First product | Create (+ activate) + optional opening stock | `server/onboarding/first-product.ts` |
| Store checklist | Live counts: warehouse, catalogue, stock, team | `server/onboarding/setup-checklist.ts` |
| Checklist persistence | **None** — recomputed from DB each call | comment in `setup-checklist.ts` |

**Implication:** Setup Agent can wrap and extend this guided path, but **session/progress persistence for conversational onboarding does not exist** and must be designed (see doc 02).

Subscription is **deliberately not** consulted by onboarding eligibility (`onboarding-eligibility.ts` header comment). Store creation still enforces entitlements separately.

---

## 5. Catalogue, pricing, imports

| Capability | Service / route | Limits / notes |
|------------|-----------------|----------------|
| Create product | `createProduct` + `POST /api/catalogue/products` | Default `activate: true` (2026-11-05); draft optional |
| Lifecycle | `applyProductLifecycle` / `transitionProductInTx` | Only **active** may `stock_in` / sale commitments |
| Categories | `POST/PATCH /api/catalogue/categories` | Org-scoped |
| Store enablement | `ProductStoreConfiguration` | Composite org FKs |
| Sell prices | `StoreSkuSellPrice`, `app/api/pricing` | CHECK `unitPrice > 0` |
| Import | `product-import-service.ts`, preview + import routes | **`MAX_IMPORT_ROWS = 500`**, `maxDuration = 60` |
| Mapping profiles | `CatalogueImportMappingProfile` | Per-store saved CSV maps |
| Barcodes | `ProductBarcode`, resolve API | Org-unique value |

Inventory listing for ops filters **`product.status === "active"`** (`inventory-balance-queries.ts`) — drafts do not appear as restock work.

---

## 6. Inventory and POS

| Capability | Evidence |
|------------|----------|
| Opening stock | `initializeOpeningStock` → `OPENING_STOCK` movement; once per warehouse×SKU |
| Receive / adjust | `inventory-commands.ts`; commitment gate `stock_in` |
| Transfers | `transfer-commands.ts` (same-store) |
| Inventory CSV import | `app/api/inventory/import*` |
| POS checkout | `completePosSale` in `$transaction`; idempotency `(storeId, idempotencyKey)` |
| Stock on sale | reserve → consume → `SALE` movement |
| Till UX | Keyboard/SKU/barcode field + optional camera scanner |

Reliable scan path for ops verification: typed/HID wedge into till search — not camera WASM.

---

## 7. Billing

| Piece | Path |
|-------|------|
| Plans | `lib/billing/plans.ts` |
| Entitlement actions | `create_store`, `add_organization_member` |
| Stripe checkout / portal / webhook | `app/api/billing/*`, `server/billing/*` |
| Snapshot | `getOrganizationBilling` |

Agent must **not** call Stripe upgrade without explicit customer approval. Prefer redirect to existing `/workspace/billing` or `billing/checkout` flow.

---

## 8. Gaps relevant to Setup Agent

| Gap | Evidence | Impact |
|-----|----------|--------|
| No `AuditLog` model | Schema; `audit.read` unused for product audit | Agent needs `SetupActionLog` or general audit table |
| No job queue | `package.json` | Long imports stay request-bound (60s / 500 rows) |
| No object storage for uploads | No S3/R2 app integration | Spreadsheet handling is multipart/in-memory today |
| No staff invite tokens | `assignStoreMember` email lookup only | Agent cannot “send invite link” without new feature |
| No AI SDK in app deps | `package.json` (only Resend) | New `SetupAIProvider` + dependency when Phase AI lands |
| No persistent setup session | Checklist is derived | Required for resume / approval / AI conversation |
| WhatsApp | Absent | Future channel only |

---

## 9. Confirmed facts vs documentation drift

| Topic | Doc claim | Code |
|-------|-----------|------|
| Plan limits Free 1 store / 2 seats | Product discussion | **Confirmed** `PLAN_ENTITLEMENTS` |
| Invite teammate | Checklist “Invite” CTA | **Misnomer** — assign after self-register |
| Audit logging | Brief: not implemented | **Confirmed** absent |
| Activate before stock | Recent workflow fix | **Confirmed** commitment gate + inventory active filter |

---

## 10. Reuse summary (high level)

The Setup Agent should **orchestrate existing services**, not reimplement:

- `registerUser` / session (already creates org)  
- `createStoreForOrganization`  
- Warehouse APIs / create path  
- `assignStoreMember` + org member status  
- `createProduct` / import / lifecycle / pricing  
- `initializeOpeningStock` / inventory import  
- `completePosSale` for smoke verification  
- `checkEntitlement` / Stripe checkout for plan changes  
- `getStoreSetupChecklist` as progress *signal* (not session store)

Full reuse matrix: see deliverable C in `02-setup-agent-technical-architecture.md`.
