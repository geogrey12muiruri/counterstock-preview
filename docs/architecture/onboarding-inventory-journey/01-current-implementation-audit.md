# 01 — Current Implementation Audit

| Field | Value |
|---|---|
| **Date** | 2026-11-08 |
| **Branch** | `main` @ `4cb0261966b2560098bbf8909fd1a6dae22c799b` |
| **Scope** | Registration → onboarding → initial inventory import (read-only) |
| **Method** | Code, Prisma models, unit/Postgres tests, local G23 table presence check |

Working tree at audit start: dirty (onboarding/inventory reliability work in progress; untracked docs and G23/G1 migrations). This audit **only adds** files under this folder.

---

## Executive reconstruction

Actual first-run path for a self-serve OWNER:

```text
Register (no session)
  → verify email (JWT + org cookie)
  → /onboarding/welcome
  → /onboarding/location  (Store + Main warehouse)
  → /onboarding/product   (name → Product+SKU+enable)
  → /onboarding/stock     (opening qty | skip | import deep-link)
  → /onboarding/ready
  → /workspace/inventory
       └─ optional ?import=1 → Import panel (upload → map → preview → commit → results)
```

**Workspace-access completion** is persisted as: organization has ≥1 **active product enabled** for a store.  
**Inventory readiness** is soft: opening stock movement and/or stock-skip cookie and/or later import; login does **not** require Milestone B.

---

## Stage A — Registration

| Dimension | Finding | Class |
|---|---|---|
| User action | Submit name, organization name, email, password on `/register` | CONFIRMED |
| Interface | `app/(auth)/register/page.tsx`, `components/auth/RegisterForm.tsx` | CONFIRMED |
| API | `POST /api/auth/register` | CONFIRMED |
| Service | `registerUser` in `server/identity/auth-service.ts` | CONFIRMED |
| Database | One txn: `User(pending_verification)` + `Organization(pending)` + `OrganizationMember(OWNER)` + `Subscription(free/active)` + `AuthToken(EMAIL_VERIFICATION)` | CONFIRMED |
| Validation | `registerBodySchema`; `SELF_SERVE_ENABLED===true` (UI+API+domain); rate limits; unique email | CONFIRMED |
| Transaction | DB atomic; email send **outside** txn | CONFIRMED |
| Failure | Duplicate email 409; txn fail 500; email fail → account pending + resend | CONFIRMED |
| Recovery | Resend verification; login while pending → 403 → pending page | CONFIRMED |
| Expected | New customer owns a Free org and can verify | — |
| Gap | No store/warehouse/product yet (by design) | — |

**No session at register** — cookie issued only after verify/login (`lib/auth/session-token.ts`, `issueSessionTokenForUser`).

---

## Stage B — Authentication & session

| Dimension | Finding | Class |
|---|---|---|
| User action | Click email link or paste token | CONFIRMED |
| API | `GET /api/auth/verify-email?token=` | CONFIRMED |
| Service | `verifyEmailWithToken` — consume token; User→active; OWNER pending orgs→active | CONFIRMED |
| Database | User + Organization status; AuthToken.consumedAt | CONFIRMED |
| Session | JWT `session_id` + optional `CURRENT_ORGANIZATION_COOKIE` | CONFIRMED |
| Post-login | `resolvePostLoginPath` → `deriveOnboardingEligibility` | CONFIRMED |

Post-login routing (`lib/auth/post-login-path.ts`):

| Eligibility | Destination |
|---|---|
| noStore (`needsLocation`) | `/onboarding/welcome` |
| inProgress (`needsProduct`) | `/onboarding/product?storeId=…` |
| completed | `/workspace` (→ inventory index redirect) |
| notEligible / no stores | `/waiting` or `/stores/new` |

---

## Stage C — Organisation / store / warehouse

| Dimension | Finding | Class |
|---|---|---|
| User action | Create first location (name, optional code) | CONFIRMED |
| Interface | `app/onboarding/(flow)/location/page.tsx` → `CreateStoreForm` | CONFIRMED |
| API | `POST /api/stores` | CONFIRMED |
| Service | `createStoreForOrganization` (`server/tenancy/store-service.ts`) | CONFIRMED |
| Database | `Store` + `StoreMember(owner)` + `Warehouse{name:"Main warehouse", type:"main"}` nested create | CONFIRMED |
| Validation | OWNER/ADMIN + `create_store` entitlement; unique store code | CONFIRMED |
| Scope | Warehouse belongs to store; store to organization created at signup | CONFIRMED |
| Auto-select | API sets current org + store cookies after create | CONFIRMED |
| Proceed without warehouse? | No — warehouse is created with store; cannot create store without Main WH in this path | CONFIRMED |
| Soft skip | Location page links to `/workspace` without creating store → post-login still forces welcome if 0 stores | CONFIRMED |

**CONFIRMED:** First warehouse is immediately active and usable for opening stock / import resolution (match by **name or code**, case-insensitive).

---

## Stage D — First product

| Dimension | Finding | Class |
|---|---|---|
| User action | Enter product name only | CONFIRMED |
| Interface | `FirstProductForm` → `/onboarding/stock` on success | CONFIRMED |
| API | `POST /api/onboarding/products/:storeId` | CONFIRMED |
| Service | `createFirstProductForOnboarding` → `createProduct` | CONFIRMED |
| Database | `Product(type=stocked, quantityMode=discrete default)`, `Sku` (generated `PRD-…`), `ProductStoreConfiguration(enabled)` | CONFIRMED |
| SKU uniqueness | Org-scoped unique on `Sku.code` | CONFIRMED |
| quantityMode | **Not** configurable in onboarding UI; defaults discrete | CONFIRMED |
| Opening on this step | Form no longer sends qty; API still accepts optional `openingStockQuantity` | CONFIRMED |
| Product vs Service | Onboarding creates **stocked Product only**; no Service path | CONFIRMED |
| Catalogue without first product? | Soft link to inventory; login re-routes to product until active+enabled exists | PARTIALLY CONFIRMED |
| Explains “product ≠ stock”? | Weak — product copy mentions stock next; Ready/checklist reinforce later | PARTIALLY CONFIRMED |

**CONFIRMED:** First product is a **real catalogue product** (not a demo stub), intended as the seed SKU for opening stock / import matching.

---

## Stage E — Stock the books (Milestone B interstitial)

| Dimension | Finding | Class |
|---|---|---|
| User action | Opening qty **or** skip **or** “import spreadsheet” | CONFIRMED |
| Interface | `app/onboarding/stock/page.tsx`, `StockTheBooksForm` | CONFIRMED |
| API | `POST /api/inventory/opening-stock`; `POST /api/onboarding/stock-skip` | CONFIRMED |
| Service | `initializeOpeningStock` → `applyStockChange`; skip sets cookie `bkg_onboarding_stock_skipped` | CONFIRMED |
| Database | `StockMovement(OPENING_STOCK)` + `InventoryBalance` **or** cookie only | CONFIRMED |
| G1 | App-level exclusivity + partial unique index; `OPENING_ALREADY_SET` | CONFIRMED |
| Import path | Skip cookie then `/workspace/inventory?import=1` | CONFIRMED |
| Login trap? | No — eligibility `complete` at product; stock not required to enter workspace | CONFIRMED |
| Resume | Stock/ready gates use opening count \|\| skip cookie; lost cookie → stock interstitial can reappear | CONFIRMED |

---

## Stage F — Ready & workspace landing

| Dimension | Finding | Class |
|---|---|---|
| Interface | `app/onboarding/ready/page.tsx` — status lines + “Open inventory” | CONFIRMED |
| Landing | `ONBOARDING_WORKSPACE_LANDING` = `/workspace/inventory`; `app/workspace/page.tsx` redirects same | CONFIRMED |
| Checklist | Live derivation in `setup-checklist.ts` (warehouse, catalogue, stock, team); shown in AppShell header | CONFIRMED |
| Completion meaning | Ready requires product complete **and** stock addressed or skipped; workspace access does not | CONFIRMED |

---

## Stage G — Inventory import journey

### G.1 Open panel

| Dimension | Finding | Class |
|---|---|---|
| User action | Import stock CTA or `?import=1` | CONFIRMED |
| Interface | `InventoryTable` → `InventoryImportPanel` / `useInventoryImportFlow` | CONFIRMED |
| Phases | upload → map → preview → commit → results | CONFIRMED |

### G.2 Spreadsheet contract (actual)

Canonical columns only (`lib/inventory/import-columns.ts`):

`warehouse`, `sku`, `quantity`, `notes?`, `mode?` (`opening` \| `receipt`)

| Spreadsheet field (example hybrid sheet) | Treated as |
|---|---|
| `product_name`, `category`, `description`, `unit`, prices, `reorder_level` | **Ignored** (unmapped) |
| `opening_stock` | Fuzzy-maps to **quantity** (contains alias `stock`); does **not** set mode | CONFIRMED |
| Missing `warehouse` | Map step requires warehouse column — **no single-WH default** | CONFIRMED |

**CONFIRMED:** Stock import does **not** create or update Products/SKUs/prices. Unknown SKU → `INVALID` / `SKU_NOT_FOUND`.

### G.3 Preview vs commit

| Dimension | Finding | Class |
|---|---|---|
| Preview API | `POST /api/inventory/import/preview` — parse/normalize; sample ≤10; **no** DB ref resolution | CONFIRMED |
| Commit API | `POST /api/inventory/import` — re-parse; durable batch (G23); resolve warehouse/SKU; post via opening/receipt InTx | CONFIRMED |
| Max rows | 500 | CONFIRMED |
| In-file duplicate WH×SKU | Commit **422** whole file | CONFIRMED |
| defaultMode UI | When Mode column unmapped, normalize hardcodes `"opening"`; `r.mode ?? defaultMode` never applies UI receipt default | CONFIRMED (bug) |
| Quantity CSV | `Number.isInteger` — **rejects decimals** before measured quantityMode validation | CONFIRMED |
| Domain qty | `positiveQtySchema` allows ≤4dp; commands respect `quantityMode` | CONFIRMED |

### G.4 G1 on import

Opening again for same WH×SKU → row `FAILED_BUSINESS` / `OPENING_ALREADY_SET` (preserve exclusivity). Receipt without prior opening → `OPENING_REQUIRED` / business failure. **CONFIRMED.**

### G.5 G23 reliability

| Decision | Code | Ops |
|---|---|---|
| D-G23-1 warn+allow identical content | Implemented | CONFIRMED |
| D-G23-2 PARTIAL; retry non-posted | Implemented | CONFIRMED |
| D-G23-3 OPENING_ALREADY_SET | Implemented | CONFIRMED |
| D-G23-4 submissionKey at commit | Client ref + unique `(storeId, submissionKey)` | CONFIRMED |
| D-G23-5 30-day unfinished payload | `payloadExpiresAt` + purge | CONFIRMED |

Migration `prisma/migrations/20261108180000_g23_inventory_import_batches` authored.  
**Local Docker** (`localhost:5435`): table `InventoryImportBatch` **present** at audit time.  
**Neon / other envs:** treat as **not authorized / not assumed applied** (completion report + `.env` Neon target).

| Recovery UX | Finding | Class |
|---|---|---|
| In-panel network retry same key | Yes | CONFIRMED |
| After panel close / browser refresh | Client state cleared; **no** batch resume UI | CONFIRMED gap |
| Results distinguish posted vs failed | `ImportResultsStep` statuses | CONFIRMED |
| Terminal INVALID / FAILED_BUSINESS | Not auto-retried; need corrected new batch | CONFIRMED |

---

## Tenancy / integrity invariants (journey-relevant)

| Invariant | Status |
|---|---|
| Register creates org for new user only | CONFIRMED |
| Store + Main WH org-scoped | CONFIRMED |
| Import resolves warehouses only in current store | CONFIRMED |
| SKU lookup org-scoped; must be store-enabled | CONFIRMED |
| Stock mutations via `initializeOpeningStock` / `receiveStock` → `applyStockChange` | CONFIRMED |
| Services not stock-imported | CONFIRMED (SKU must exist as Product SKU) |
| No catalogue upsert via stock import | CONFIRMED |

---

## Tests consulted (not E2E proof)

- `server/onboarding/onboarding-routes.test.ts`, `onboarding-eligibility.test.ts`, `first-product.test.ts`
- `server/inventory/inventory-import-service.test.ts`, `inventory-import-g23.postgres.test.ts`
- `app/api/onboarding/products/[storeId]/route.test.ts`
- G1 / G23 architecture docs `02`–`09` under `docs/architecture/inventory-reliability/`

---

## Traceability summary

Full code path from register → inventory import **can be traced**. End-to-end browser journey was **not** executed in this audit (read-only + no mutating E2E). Local G23 schema presence verified via read-only `psql` against Docker only.
