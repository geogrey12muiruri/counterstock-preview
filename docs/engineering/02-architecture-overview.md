# CounterStock — Architecture Overview

| Field | Value |
|-------|-------|
| **Product** | CounterStock |
| **Document identifier** | 02 |
| **Document type** | Internal Engineering — Architecture Overview |
| **Status** | Draft — evidence-backed |
| **Date prepared** | 2026-11-02 |
| **Codebase snapshot** | Branch `counterstock/pos-and-ui` @ `c8efb67` |
| **Relationship** | Expands architecture introduced in [`01-system-brief.md`](./01-system-brief.md). Does not replace the System Brief. |

### Scope

This document describes **how CounterStock is structured and how requests and domain operations flow** through the implemented codebase. It is for developers, technical reviewers, and maintainers.

Claims are grounded in repository inspection. Where behaviour depends on optional env keys or unverified hosting, that is stated explicitly.

---

## 1. Architectural overview

### Style

CounterStock is a **modular monolith**:

- One Next.js 15 (App Router) deployment serves UI (RSC + client components) and HTTP API route handlers.
- Domain rules live in TypeScript modules under `server/*`.
- Persistence is PostgreSQL via Prisma.
- There is **no** separate backend process, message bus, or microservice mesh in this repository.
- There are **no** Next.js Server Actions (`"use server"` not used); mutations go through `app/api/**` Route Handlers (or RSC reads via Prisma in pages).

### Runtime boundaries

| Boundary | Responsibility |
|----------|----------------|
| Browser | Auth UI, workspace shell, till cart, camera scanner UI, `fetch` to APIs, browser print |
| Next.js RSC | Session/store gates, initial data for pages, HTML shell |
| Next.js Route Handlers | Thin HTTP: session, Zod, call domain |
| `server/*` | Business rules, transactions, tenancy checks |
| Prisma + PostgreSQL | Schema, constraints, row locks, durable state |
| Optional externals | Stripe (SaaS billing), Resend, Google OIDC, import AI, jsDelivr WASM |

### High-level system architecture

```mermaid
flowchart TB
  subgraph Browser
    Pages["RSC pages + client components"]
    Till["Till / catalogue / inventory UI"]
    Scan["BarcodeCameraScanner"]
  end

  subgraph FrontAssets["Frontend asset loading"]
    JSChunk["barcode-detector JS<br/>Next.js client bundle / dynamic chunks"]
    CDN["jsDelivr zxing-wasm WASM<br/>default runtime locateFile — not self-hosted"]
  end

  subgraph Next["Next.js modular monolith"]
    RSC["App Router RSC<br/>requireWorkspaceContext"]
    API["app/api/* Route Handlers"]
    Dom["server/* domain modules"]
    Lib["lib/auth · tenancy · validations · rbac"]
  end

  DB[(PostgreSQL via Prisma)]
  Ext["Optional: Stripe · Resend · Google · Groq/OpenRouter"]

  Pages --> RSC
  Till --> API
  Scan -.->|"dynamic import barcode-detector/ponyfill"| JSChunk
  Scan -.->|"runtime fetch of .wasm"| CDN
  RSC --> Lib
  RSC --> Dom
  API --> Lib
  API --> Dom
  Dom --> DB
  Dom -.-> Ext
  RSC --> DB
```

---

## 2. Application structure and module boundaries

### Major areas

| Area | Primary location | Responsibility |
|------|------------------|----------------|
| App Router UI | `app/(auth)`, `app/workspace`, `app/onboarding`, `app/stores` | Screens; workspace layout gates store context |
| HTTP API | `app/api/**` (~76 `route.ts` handlers) | Auth, catalogue, inventory, POS, orders, purchasing, billing, health |
| Identity | `server/identity`, `lib/auth` | Register/login/verify/reset, OAuth, JWT session cookie |
| Tenancy | `server/tenancy`, `lib/tenancy` | Org context, store access, entitlements, workspace gate |
| Catalogue | `server/catalogue` | Products, SKUs, barcodes, import, lifecycle, commitment locks |
| Pricing | `server/pricing` | Store×SKU sell prices |
| Inventory | `server/inventory` | Opening/receive/adjust, balances, transfers, warehouses |
| Orders | `server/orders` | Counter sales lifecycle (non-POS channel) |
| POS | `server/pos` | Till search, checkout, receipt queries, idempotency |
| Purchasing | `server/purchasing` | PO create/order/receive |
| Suppliers / customers | `server/suppliers`, `server/customers` | Store-scoped master data |
| Billing | `server/billing`, `lib/billing` | Stripe checkout/portal/webhook, plan entitlements |
| Security | `server/security/rate-limit` | Auth abuse limits (Postgres buckets) |
| Email | `server/email` | Resend or console transport |
| Onboarding | `server/onboarding` | Setup checklist, first-product flows |
| Shared UI | `components/**` | Presentation only (convention: no Prisma in components) |
| Validations | `lib/validations` | Zod schemas for API bodies |

### How modules communicate

```text
UI / RSC  →  (optional thin API)  →  server/<domain>  →  prisma  →  PostgreSQL
                 ↑
            lib/* helpers (auth, tenancy matrices, quantity, Zod)
```

- **Catalogue ↔ inventory/POS/orders/purchasing** share commitment eligibility and quantity-mode checks (`server/catalogue/commitment-eligibility.ts`, `quantity-policy.ts`).
- **Inventory** is the shared stock engine: `applyStockChange`, `reserveQuantity`, `consumeReservedStock`.
- **Boundaries are folder-based, not enforced by a DI container.** Some RSC pages call Prisma directly (e.g. till page loads warehouses/customers) after tenancy gates — a thinner “API-only” boundary is not absolute.

### Less distinct boundaries

- Legacy `lib/rbac` (`User.role` matrix) coexists with Slice-5 org authorization; tenant ops must use org/`canInStore` paths.
- Operational tables still carry nullable denormalized `organizationId` (Release 2 incomplete).
- UI capability flags (e.g. `canCheckout`) are UX only; APIs/domain re-check.

---

## 3. Request lifecycle

### Typical authenticated API mutation (e.g. POS checkout)

```mermaid
sequenceDiagram
  participant B as Browser
  participant RH as Route Handler
  participant S as getSessionUser
  participant T as resolveStoreAccess / canInStore
  participant Z as Zod schema
  participant D as Domain (e.g. completePosSale)
  participant DB as PostgreSQL

  B->>RH: POST /api/pos/checkout (+ session cookie)
  RH->>S: Verify JWT, load User
  alt no session
    RH-->>B: 401
  end
  RH->>T: Active store hint + membership
  alt no access
    RH-->>B: 403
  end
  RH->>Z: safeParse body
  alt invalid
    RH-->>B: 422
  end
  RH->>D: completePosSale(actor, storeId, body)
  D->>T: canInStore(pos.checkout)
  D->>DB: $transaction (sale + stock)
  D-->>RH: ok / domain error
  RH-->>B: 201 JSON / error JSON
```

### Typical workspace page (RSC)

1. Browser navigates to `/workspace/...`.
2. `app/workspace/layout.tsx` calls `requireWorkspaceContext()` (React `cache` per request).
3. Session missing → redirect `/login`; no stores → post-login path; ambiguous store → `/stores/select`.
4. Store hint cookie re-verified via `resolveStoreAccess`; fail closed.
5. Page may load Prisma data and pass props to client components; mutations still go through APIs.

### Differences by surface

| Surface | Auth gate | Data / mutation |
|---------|-----------|-----------------|
| RSC workspace | `requireWorkspaceContext` | Prisma reads in layout/pages; mutations via `fetch` APIs |
| API routes | Per-handler `getSessionUser` + tenancy (convention) | Domain services |
| Public health | None | `SELECT 1` |
| Stripe webhook | Stripe signature | Billing service |
| Auth routes | Rate limits; issue session on success | Identity service |

**Not every route is identical.** There is no edge `middleware.ts` / `proxy.ts` in this tree; coverage depends on each handler and domain function. Exhaustive route audit was not performed for this document.

---

## 4. Authentication and authorization architecture

### Authentication (who is the user?)

| Piece | Implementation |
|-------|----------------|
| Credential | Email/password (bcrypt) and optional Google OIDC |
| Session | HTTP-only cookie `session_id`: JWT HS256 claims `{ userId, sv }` (`lib/auth/session-token.ts`) |
| Resolution | `getSessionUser()` loads User; requires `status === active` and matching `sessionVersion` |
| Invalidation | Bump `User.sessionVersion` (logout-all, password change, etc.) |

Authentication does **not** embed role, org, or store in the token.

### Authorization (what may they do?)

| Layer | Source of truth |
|-------|-----------------|
| Tenant role | `OrganizationMember.role`: OWNER \| ADMIN \| OPERATOR |
| Store scope | OWNER/ADMIN: all stores in org; OPERATOR: requires `StoreMember` row |
| Permissions | `lib/tenancy/organization-permissions.ts` + helpers in `organization-roles.ts` |
| Platform | `User.platformRole === PLATFORM_ADMIN` for platform-only permissions — not an implicit cross-tenant bypass in `canInStore` |
| Legacy | `User.role` / `lib/rbac/policy.ts` — **not** tenant authority |

### Representative authorization flow

```mermaid
flowchart TD
  A[HTTP or RSC] --> B{getSessionUser}
  B -->|null| U[401 / redirect login]
  B -->|user| C{Store / org context}
  C -->|cookie hint| D[resolveStoreAccess / resolveOrganizationContext]
  D -->|fail| F[403 / 404 / redirect select]
  D -->|ok| E{organizationRoleCan / canInStore}
  E -->|deny| F
  E -->|allow| G[Domain command]
  G --> H[Prisma transaction]
```

### Important limitations

- No centralized edge authz gate.
- OPERATOR is broad (stock, pricing, purchasing, till).
- UI nav filters are not the security boundary.
- Route-level store checks are conventional; domain re-checks are the stronger pattern where present.

---

## 5. Multi-tenancy and data ownership

### Boundaries

```mermaid
erDiagram
  Organization ||--o{ OrganizationMember : has
  Organization ||--o| Subscription : has
  Organization ||--o{ Store : owns
  Organization ||--o{ Product : catalogue
  Organization ||--o{ Sku : catalogue
  Organization ||--o{ ProductBarcode : catalogue
  User ||--o{ OrganizationMember : joins
  User ||--o{ StoreMember : assigned
  Store ||--o{ StoreMember : members
  Store ||--o{ Warehouse : locations
  Store ||--o{ SalesOrder : sales
  Store ||--o{ PurchaseOrder : purchasing
  Warehouse ||--o{ InventoryBalance : stock
  Sku ||--o{ InventoryBalance : stock
  Product ||--o| Sku : optional_sku
  Warehouse ||--o{ StockMovement : movements
  Sku ||--o{ StockMovement : movements
```

Cardinality notes (schema-backed):

- **Organization → Subscription:** `Subscription.organizationId` is `@unique` and required; `Organization.subscription` is optional (`Subscription?`). Cardinality is **one organization to zero-or-one subscription** (writers normally create a Free row; the FK does not force every org to have one at the DB level beyond application practice).
- **Product → Sku:** `Sku.productId` is `@unique`; `Product.sku` is `Sku?`. Cardinality is **one product to zero-or-one SKU** (Phase 1 *intent* is exactly one SKU per product once created; the schema still allows a product without a SKU row).
- **InventoryBalance ↔ StockMovement:** **no direct FK**. `StockMovement` references `warehouseId` and `skuId` independently. `InventoryBalance` is uniquely keyed by `(warehouseId, skuId)`. Ledger rows align to balances by that pair, not by `inventoryBalanceId`.

| Concept | Ownership |
|---------|-----------|
| Tenant | `Organization` |
| Operations | `Store` under an organization |
| Catalogue | Org-scoped Product / Sku / Category / ProductBarcode |
| Inventory | Warehouse → Store → Organization |
| Sell price | `StoreSkuSellPrice` with composite org FKs |
| Store enablement | `ProductStoreConfiguration` with composite org FKs |

### Context establishment

- Org cookie / store cookie = **hints only**.
- Catalogue context derives `organizationId` from the **store row**, not a client-supplied org id (`server/catalogue/catalogue-context.ts`).
- Membership must be active; org must be `active`.

### Database vs application isolation

| Stronger DB guarantees | Weaker / app-level today |
|------------------------|---------------------------|
| Store/catalogue/price/config composite org FKs (M1–M4) | Nullable `organizationId` on Warehouse, InventoryBalance, StockMovement, transfers, sales/PO lines (M5 expand; M6/M7 pending) |
| Unique `(warehouseId, skuId)` balance | Cross-org integrity on those operational rows relies on writers copying org from store |
| POS `(storeId, idempotencyKey)`, `(storeId, receiptNumber)` | Supplier/Customer scoped by `storeId` only (no org column) |

**Do not claim complete database-enforced tenant isolation for all operational tables.**

---

## 6. Domain and application logic

### Pattern

```text
Route Handler (thin)
  → Zod validation (lib/validations)
  → Domain command/query (server/<module>)
       → canInStore / catalogue context
       → prisma.$transaction when mutating critical state
       → Prisma Client (no separate repository layer)
```

There is **no** formal repository or CQRS framework. “Queries” and “commands” are naming conventions (`*-queries.ts`, `*-commands.ts`).

### Where business rules live

| Concern | Location (examples) |
|---------|---------------------|
| Stock math / locks | `server/inventory/apply-stock-change.ts`, `reserve-stock.ts` |
| POS pricing, payment settle, idempotency | `server/pos/pos-checkout.ts`, `pos-idempotency.ts`, `pos-discount-policy.ts` |
| Product sellability / lifecycle | `server/catalogue/commitment-eligibility.ts`, lifecycle services |
| Quantity discrete vs measured | `server/catalogue/quantity-policy.ts`, `lib/quantity.ts` |
| Plan limits | `lib/billing/plans.ts` + org context entitlements |
| Transfer same-store rule | `transfer-commands.ts` (`TRANSFER_CROSS_STORE`) |

Consistency is generally good for inventory/POS (shared primitives). New features must call those primitives rather than updating balances ad hoc.

---

## 7. Data and persistence architecture

### Roles

| Component | Role |
|-----------|------|
| PostgreSQL | System of record; CHECKs; uniques; row locks via SQL |
| Prisma | Schema, migrations, typed client |
| `server/db/client.ts` | Singleton client; regenerates if schema delegates drift in dev |

### Transaction and concurrency patterns

- Interactive `prisma.$transaction` for POS, counter confirm/fulfill, PO receive, transfers.
- Inventory: `SELECT … FOR UPDATE` on balance rows; ordered locking (`sortLinesForLocking`).
- POS receipts: `Store … FOR UPDATE` then allocate `POS-YYYYMMDD-####`.
- POS idempotency: unique `(storeId, idempotencyKey)` + payload hash; `P2002` → replay.
- M10 CHECKs: `0 ≤ quantityReserved ≤ quantityOnHand`.

### Migration strategy

- Versioned SQL under `prisma/migrations/`.
- **Configured production/build command (exact):** `package.json` script `"build"` is  
  `prisma generate && prisma migrate deploy && next build`.  
  `vercel.json` sets `"buildCommand": "npm run build"`, so Vercel invokes that same script (not a separately invented sequence).  
  Related scripts: `postinstall` → `prisma generate`; `db:migrate:deploy` → `prisma migrate deploy` alone for manual ops.
- Manual down SQL may exist under `prisma/rollbacks/` (not Prisma-managed auto-rollback).

### Domain relationship overview (selected)

```mermaid
erDiagram
  Organization ||--o{ Store : owns
  Store ||--o{ Warehouse : has
  Warehouse ||--o{ InventoryBalance : holds
  Sku ||--o{ InventoryBalance : tracked_as
  Warehouse ||--o{ StockMovement : ledger
  Sku ||--o{ StockMovement : ledger
  Store ||--o{ SalesOrder : records
  SalesOrder ||--o{ SalesOrderLine : contains
  Sku ||--o{ SalesOrderLine : sold_as
  Store ||--o{ PurchaseOrder : records
  PurchaseOrder ||--o{ PurchaseReceipt : receives
  Warehouse ||--o{ StockTransfer : from_or_to
```

`StockMovement` has no Prisma relation to `InventoryBalance`; both share the warehouse×SKU identity. Money and quantities use `Decimal(18, 4)`. Soft delete is not used; status enums/strings apply.

---

## 8. Critical business workflows

### A. POS checkout

**Verified path:** `TillWorkspace` → `POST /api/pos/checkout` → `completePosSale`.

```mermaid
sequenceDiagram
  participant UI as TillWorkspace
  participant API as /api/pos/checkout
  participant POS as completePosSale
  participant DB as PostgreSQL

  UI->>API: lines skuId+qty, payment, idempotencyKey
  Note over UI: No client unitPrice
  API->>POS: session + store access + Zod
  POS->>DB: begin transaction
  POS->>DB: authoritative StoreSkuSellPrice
  POS->>DB: commitment + qty mode checks
  POS->>DB: allocate receipt under Store FOR UPDATE
  POS->>DB: create SalesOrder FULFILLED + lines
  loop stocked SKUs
    POS->>DB: reserve then consumeReservedStock + SALE movement
  end
  POS->>DB: commit
  POS-->>UI: receipt payload (or replayed)
```

| Aspect | Behaviour |
|--------|-----------|
| Pricing | Server-only from `StoreSkuSellPrice` |
| Payment recording | Tender metadata on `SalesOrder`: `paymentMethod` (`CASH` \| `MOBILE_MONEY` \| `CARD`), `amountTendered`, `changeDue`, optional `paymentReference`. Cash may produce change; `MOBILE_MONEY` / `CARD` must equal the sale total. This **records** the chosen tender — it is **not** a payment-provider integration (no M-Pesa STK Push, card terminal SDK, or gateway charge). |
| Stock | Same reserve then `consumeReservedStock` path as counter fulfill, inside one txn |
| Idempotency | `(storeId, key)` + hash |
| UI stock | Advisory |

### B. Inventory movement

**Physical on-hand changes** go through writers that create append-only `StockMovement` rows:

| Operation | On-hand | Reserved | Creates `StockMovement`? |
|-----------|---------|----------|---------------------------|
| `applyStockChange` | Updated (delta or set-to) | Unchanged (must keep `onHand ≥ reserved`) | **Yes** — snapshots `quantityBefore` / `quantityAfter` |
| `reserveQuantity` | Unchanged | Increased | **No** |
| `releaseReservedQuantity` | Unchanged | Decreased | **No** |
| `consumeReservedStock` | Decreased | Decreased (same qty, one UPDATE) | **Yes** — typically `SALE` (or caller-supplied type) |

Central physical writer: `applyStockChange` (lock balance → validate → insert movement → update on-hand). Used for opening stock, receipts, adjustments, transfer out/in, etc.

Reservation/release only mutate `InventoryBalance.quantityReserved` under the balance row lock; they are **not** ledgered as `StockMovement` rows. Consumption both reduces physical stock and clears reservation, then writes the movement (M10 requires on-hand and reserved to move together in one statement).

Movement types include `OPENING_STOCK`, `RECEIPT`, `ADJUSTMENT`, `TRANSFER_OUT`/`IN`, `SALE`.

### C. Purchasing and receiving

Lifecycle: draft → **order** (status only) → **receive** (partial receives supported via `PurchaseReceipt`).

`receivePurchaseOrder` runs in a transaction: authorize `purchasing.write`, validate remaining quantities, create receipt lines, `applyStockChange` with `RECEIPT` for stocked products.

Ordering does **not** mutate stock.

### D. Store transfers

Same-store only (`from.storeId === to.storeId`).

| Step | Stock effect |
|------|----------------|
| Draft create/update | None |
| Ship | `TRANSFER_OUT` at source; status `IN_TRANSIT` |
| Receive | `TRANSFER_IN` at destination (opening required at dest); `COMPLETED` |
| Cancel draft | Status only |
| Cancel in-transit | Restock source then cancel |

Cross-store transfers: **not implemented**.

### Counter orders vs POS

Counter: DRAFT → confirm (reserve) → fulfill (consume) or cancel (release). POS channel is blocked from that lifecycle and lands directly as `FULFILLED`.

---

## 9. External integrations and infrastructure boundaries

| Integration | Side | Role | Sync? | Operational caveat |
|-------------|------|------|-------|--------------------|
| Stripe | Server | Org subscription checkout/portal/webhook | Sync HTTP + webhook | Needs keys; not till tender |
| Resend | Server | Auth email | Sync send | Console fallback without key |
| Google OAuth | Server + browser redirect | Alternate login | Sync OIDC | Needs client id/secret |
| Groq / OpenRouter | Server | Optional import mapping assist | Sync | Optional |
| Cloudinary | Browser (static URLs) | Marketing/auth media | N/A | Not product uploads |
| barcode-detector / zxing-wasm | Browser | Camera decode | WASM fetch at runtime | Default jsDelivr; self-hosting not done; preview not verified |
| Neon / Vercel | Infra (documented) | Host DB / app | — | CounterStock preview mapping **Unknown** |

---

## 10. Architectural constraints and technical debt

1. **Modular monolith** — scale-out is vertical/app replicas + Postgres; no domain service extraction yet.
2. **Authz by convention** — no edge middleware; new routes can omit checks if authors skip patterns.
3. **Nullable operational `organizationId`** — DB composite org FKs incomplete (M6/M7).
4. **Receipt serialization** — per-store `FOR UPDATE` limits concurrent till throughput.
5. **RSC + Prisma coupling** — some pages bypass API layer for reads.
6. **Legacy RBAC types** — risk of confusion with org-role SoT.
7. **Barcode WASM CDN dependency** — frontend reliability tied to third-party asset fetch unless self-hosted.
8. **Observability / in-repo CI** — not found in this tree; hosting-level tooling unverified.
9. **Import sync + 500-row cap** — large onboarding remains request-bound.

---

## 11. Architecture decisions and unresolved questions

### Confirmed decisions (evident in code)

| Decision | Evidence |
|----------|----------|
| Modular monolith on Next.js | Package layout; no separate API package |
| JWT cookie identity-only | `session-token.ts`, `get-session.ts` |
| Org membership as tenant authority | `organization-permissions.ts`, `store-access.ts` |
| Shared inventory engine | `apply-stock-change` / `reserve-stock` used across domains |
| POS one-shot fulfill + durable idempotency | `pos-checkout.ts`, unique indexes |
| Server-authoritative POS prices | `resolveAuthoritativeLinePrices` |
| Same-store transfers only | `TRANSFER_CROSS_STORE` |
| Migrate-on-build | `package.json` `build` script |

### Apparent implementation choices (not formal ADRs)

- No Server Actions; REST-ish Route Handlers.
- Postgres rate-limit buckets instead of Redis.
- Decimal(18,4) everywhere for qty/money.
- Embed payment/receipt fields on `SalesOrder`.

### Unresolved / needs future review

- CounterStock preview vs BKG Stock production infrastructure mapping.
- Release 2 org NOT NULL contracts timeline.
- Cashier role / discount dual-control (BD-1, BD-6).
- Self-hosted ZXing WASM delivery.
- Whether ESC/POS or eTIMS enter scope.
- Centralized auth middleware vs continued per-route discipline.
- Measured multi-till performance targets.

---

## 12. Evidence table (selected claims)

| Architectural claim | Evidence | Demonstrates | Status |
|---------------------|----------|--------------|--------|
| Modular monolith | `app/`, `server/`, single Next deploy | No separate backend | Verified |
| No Server Actions | No `"use server"` matches | Mutations via Route Handlers | Verified |
| Workspace store gate | `require-workspace-store.ts`, `workspace/layout.tsx` | RSC fail-closed tenancy | Verified |
| Org authz SoT | `organization-permissions.ts`, `store-access.ts` | Not JWT roles | Verified |
| Shared stock engine | `apply-stock-change.ts`, POS + PO + transfer callers | One mutation style | Verified |
| POS atomic checkout | `completePosSale` `$transaction` | Sale + stock together | Verified |
| POS idempotency | schema unique + `pos-checkout.idempotency.postgres.test.ts` | Concurrent same-key | Verified (tests; not re-run here) |
| No edge middleware/proxy | File search at repo root | Per-route authz | Verified absent |
| Nullable ops org ids | `prisma/schema.prisma` comments M5/M6/M7 | Incomplete DB tenant contract | Verified |
| WASM default CDN | `barcode-detector` / `zxing-wasm` package defaults | Runtime third-party fetch | Verified |

---

## Related documents

- [`01-system-brief.md`](./01-system-brief.md) — product identity, capabilities, barcode investigation, limitations
- [`EVIDENCE_LOG_SYSTEM_PROPERTIES.md`](./EVIDENCE_LOG_SYSTEM_PROPERTIES.md) — working ops/correctness notes

---

*End of Architecture Overview.*
