# CounterStock — Engineering System Brief

| Field | Value |
|-------|-------|
| **Product** | CounterStock |
| **Document type** | Engineering System Brief |
| **Status** | Draft — evidence-backed baseline |
| **Date prepared** | 2026-11-01 |
| **Codebase snapshot** | Branch `counterstock/pos-and-ui` @ `c8efb67` |
| **Scope** | Technical identity, architecture, implemented capabilities, boundaries, dependencies, and known limitations of the CounterStock application as it exists in this repository |

### Evidence and verification note

Claims in this brief are classified as:

| Classification | Meaning |
|----------------|---------|
| **Implemented and verified** | Supported by source (and usually automated tests) in this repository |
| **Implemented, verification incomplete** | Code exists; production/preview behaviour not adequately confirmed |
| **Partially implemented** | Incomplete capability or advisory-only surface |
| **Not implemented** | No implemented capability found in inspected scope |
| **Unknown** | Insufficient evidence |

This document does not assert production readiness, enterprise security posture, or live-preview operational status unless evidence supports it. Discovery findings dated 2026-11-01 (including `npm run test` → 85 files / 811 tests passed) are cited where re-run was not required for this brief.

---

## 1. Product overview

CounterStock is a browser-based **inventory and point-of-sale (POS)** application for small multi-shop retailers. It combines:

- Organization-scoped product catalogue and store-level pricing
- Warehouse inventory balances and stock movements
- Purchasing and same-store transfers
- A web till for counter checkout with receipt history

Primary operators are organization **owners/admins** and store **operators** (cashiers use the same operator permission set today). Suppliers and customers are data records, not login accounts.

Inventory and till sales share one stock engine: POS checkout consumes reserved stock and writes `SALE` movements against the same `InventoryBalance` rows used by receiving, adjustments, transfers, and counter orders.

Product branding in UI code uses the working name “Counterstock” (`lib/brand.ts`). This brief uses **CounterStock** as the product name.

---

## 2. Product boundaries

| Outside CounterStock | Relationship |
|----------------------|--------------|
| **BKG Stock production** | Separate Git remote (`origin` → `bkg-stock-app`) and historical brand/docs path. Same codebase lineage; **not** assumed to be the same Vercel/Neon deployment as CounterStock preview. Mapping is **Unknown** without independent infra verification. |
| **Card terminals / M-Pesa STK** | Till records `CASH` / `MOBILE_MONEY` / `CARD` as sale metadata only — no payment gateway or STK Push |
| **Hardware printers / drawers / scales** | Browser `window.print` only; no ESC/POS or device drivers |
| **eTIMS / KRA fiscal devices** | Not present in code or migrations |
| **Stripe** | Optional SaaS **subscription** billing for the organization plan — not in-store tender |
| **Resend / Google OAuth / Groq / OpenRouter** | Optional identity/email/import-assist services; gated by environment variables |
| **Cloudinary** | Marketing/auth media URLs only — not product image storage |

---

## 3. Core capabilities

| Area | Status | Evidence (representative) |
|------|--------|---------------------------|
| Authentication (password, email verify, reset, session JWT) | Implemented and verified | `server/identity/auth-service.ts`, `lib/auth/session-token.ts`, identity tests |
| Google OAuth | Implemented, verification incomplete without keys | `server/identity/oauth/*`, `/api/auth/oauth/google/*` |
| Organizations, membership, Free/Standard/Business entitlements | Implemented and verified (entitlement logic + isolation tests) | `Organization`, `OrganizationMember`, `Subscription`; `lib/billing/plans.ts` |
| Stores, warehouses, store assignment | Implemented and verified | `server/tenancy/store-access.ts`, warehouse APIs |
| Authorization (org roles OWNER/ADMIN/OPERATOR) | Implemented and verified | `lib/tenancy/organization-permissions.ts`, `canInStore` |
| Dedicated cashier role | Not implemented | Explicit POS Phase 1 non-goal (BD-6) |
| Catalogue, SKU, categories, lifecycle | Implemented and verified | `server/catalogue/*`, Postgres lifecycle tests |
| Product barcodes (entity + resolve API) | Implemented and verified (data path) | `ProductBarcode`, `barcode-service.ts`, migration `20261031120000_product_barcode` |
| Camera barcode decoding | Partially implemented — **live preview not verified**; WASM delivery risk | `BarcodeCameraScanner.tsx`; see §8 |
| Inventory balances, opening/receive/adjust | Implemented and verified | `apply-stock-change.ts`, `inventory-invariant.postgres.test.ts` |
| Same-store transfers | Implemented and verified | `transfer-commands.ts`; cross-store rejected |
| Inter-store transfers | Not implemented | `TRANSFER_CROSS_STORE` |
| Purchase orders + receiving | Implemented and verified | `server/purchasing/*` |
| Counter sales orders (draft → confirm → fulfill) | Implemented and verified | `server/orders/*` |
| POS till workspace | Implemented; browser E2E not present | `/workspace/till`, `TillWorkspace.tsx` |
| POS checkout (server prices, stock, receipt, idempotency) | Implemented and verified (unit + Postgres idempotency) | `completePosSale`, `pos-checkout*.test.ts` |
| Payment recording | Partially implemented | Columns on `SalesOrder`; no Payment model; no gateway |
| Receipts | Partially implemented | `receiptNumber` on sale; browser print; no Receipt model |
| Catalogue / inventory import-export | Implemented and verified (capped) | `xlsx`, import services; `MAX_IMPORT_ROWS = 500` |
| Stripe subscription billing | Implemented, verification incomplete without keys | `/api/billing/*`, `docs/BILLING_PHASE1.md` |
| Offline POS | Not implemented | Documented non-goal |
| Returns / voids | Not implemented | POS channel blocked from counter cancel path |
| Audit logging | Not implemented | `audit.read` permission exists; no AuditLog model |
| Automated CI (in-repo) | Not found in inspected repository | No `.github/workflows` (or other CI configs) under this tree; external CI not verified |
| Application-level APM | Not identified | No app Sentry/OTel integration found; hosting-level monitoring not verified |

---

## 4. Technical architecture

### Stack (installed and in active use)

| Layer | Technology | Role |
|-------|------------|------|
| Runtime | Node ≥ 20, Next.js 15 (App Router) | SSR pages + Route Handlers |
| UI | React 19, Tailwind CSS 4 | Workspace / till / auth UI |
| Domain | TypeScript modules under `server/` | Business rules and transactions |
| Validation | Zod | Request bodies and env |
| Persistence | Prisma 6 + PostgreSQL | Schema, migrations, queries |
| Auth tokens | jose (HS256 JWT), bcryptjs | Session cookie + passwords |
| Tests | Vitest | Unit and Postgres-backed suites |

### Layering

```text
Browser → app/ (pages + thin API) → server/* (domain) → Prisma → PostgreSQL
```

There is **no** separate backend service. Edge request interception and authorization are separate concerns (see below).

### Architecture diagram

```mermaid
flowchart TB
  subgraph Client["Browser"]
    UI["Workspace / Till / Auth UI"]
    Cam["BarcodeCameraScanner"]
  end

  subgraph FrontAssets["Frontend asset loading (not app API)"]
    JSChunk["barcode-detector JS<br/>Next client bundle / dynamic chunks"]
    CDN["jsDelivr zxing-wasm WASM<br/>(default; not self-hosted)"]
  end

  subgraph Next["Next.js modular monolith"]
    API["app/api/* route handlers"]
    RSC["RSC pages + requireWorkspaceContext"]
    Dom["server/* domain modules"]
    Lib["lib/auth, lib/tenancy, lib/rbac, validations"]
  end

  DB[(PostgreSQL)]
  Ext["Optional: Stripe · Resend · Google OIDC · Groq/OpenRouter"]

  UI --> API
  UI --> RSC
  Cam -.->|"dynamic import"| JSChunk
  Cam -.->|"runtime fetch"| CDN
  API --> Lib
  RSC --> Lib
  API --> Dom
  Dom --> DB
  Dom -.-> Ext
```

Scanner JavaScript is loaded as a **client-side** dynamic import of `barcode-detector/ponyfill` (bundled/chunked by Next). The WASM binary is fetched at runtime from jsDelivr by default. Neither path goes through an application API route for decoding. Product barcode **lookup** after a scan still uses normal catalogue APIs (e.g. `/api/catalogue/barcodes/resolve`) when the UI resolves a value — that is data access, not WASM loading.

### Request interception versus authorization

**Request interception / proxy**

| Check | Finding |
|-------|---------|
| `middleware.ts` | **Not present** in the inspected repository (search at repo root and under `src/`) |
| `proxy.ts` | **Not present** on the inspected tree or at `HEAD`. Older product docs (`docs/USER_STORIES_FOUNDATION.md`) mention `proxy.ts` as “Done”; that reference is **stale relative to this codebase** |
| `next.config.ts` headers / CSP | No `headers()` CSP (or similar) configuration found |

A proxy or middleware file, even if added later for CSP or pathname redirects, would **not** by itself constitute centralized API authentication or authorization. No such interceptor was found in this inspection.

**Authentication and authorization (actual pattern)**

| Concern | Where enforced (representative) |
|---------|----------------------------------|
| Session identity | `getSessionUser()` (`lib/auth/get-session.ts`) — JWT cookie → DB user + `sessionVersion` |
| Workspace / store context (RSC) | `requireWorkspaceContext` (`server/tenancy/require-workspace-store.ts`) |
| Store membership | `resolveStoreAccess` / `canInStore` (`server/tenancy/store-access.ts`) |
| Operation permissions | Org-role matrix (`lib/tenancy/organization-permissions.ts`) + domain checks (e.g. `completePosSale` requires `pos.checkout`) |
| Public / non-session routes | e.g. `GET /api/health` (unauthenticated DB ping); Stripe `POST /api/billing/webhook` (signature verification, not session) |

Representative authenticated API: `POST /api/pos/checkout` — `requireSession` → store hint → `resolveStoreAccess` → Zod → `completePosSale` (which re-checks `canInStore`).

Domain services often enforce authorization independently of the route (e.g. inventory/POS commands call `canInStore`). **Route coverage was sampled, not exhaustively audited** — every new endpoint must still apply session + tenancy checks; absence of middleware means there is no automatic edge gate.

### Integrity mechanisms (high level)

- Interactive `prisma.$transaction` for POS checkout and many inventory commands
- Row locks (`FOR UPDATE`) on inventory balances; Store lock for receipt allocation
- Database CHECKs (e.g. M10 inventory invariant; positive sell price)
- POS idempotency unique constraint on `(storeId, idempotencyKey)`

---

## 5. Multi-tenancy and data ownership

| Concept | Behaviour | Status |
|---------|-----------|--------|
| Tenant boundary | **Organization** | Implemented and verified |
| Operational scope | **Store** (warehouses under store) | Implemented and verified |
| Authority | `OrganizationMember.role` (OWNER / ADMIN / OPERATOR) | Implemented and verified |
| Store assignment | OPERATOR requires `StoreMember`; OWNER/ADMIN see all org stores | Implemented and verified |
| Session | JWT `{ userId, sv }` only — roles loaded from DB | Implemented and verified |
| Org/store cookies | Hints only; re-verified against membership | Implemented and verified |
| Catalogue ownership | Org-scoped (`Product` / `Sku` / `Category` / `ProductBarcode`) | Implemented and verified |
| Inventory ownership | Via warehouse → store → organization | Implemented and verified (app path) |
| Platform admin | `User.platformRole`; not an implicit cross-tenant bypass | Implemented and verified |

**Remaining ownership gap:** several operational tables still have **nullable** denormalized `organizationId` (Warehouse, InventoryBalance, StockMovement, transfers, sales/PO lines) pending Release 2 contracts (M6/M7). Cross-org integrity for those tables remains **application-level** until composite FK contracts land. Do not describe tenancy as fully closed at the database layer for all operational rows.

Legacy `User.role` and `StoreMember.memberRole` are **not** the authorization source of truth for tenant operations.

---

## 6. POS and inventory integrity (summary)

A completed till sale (`completePosSale` in `server/pos/pos-checkout.ts`):

1. Validates session, active store, `pos.checkout` permission, and Zod body
2. Resolves **server** sell prices from `StoreSkuSellPrice` (client unit prices are not accepted)
3. Inside one DB transaction: create `SalesOrder` (`channel = POS`, `status = FULFILLED`) with payment fields and receipt number; for stocked lines, reserve then consume inventory under balance locks; write `SALE` stock movements
4. Uses durable idempotency (`idempotencyKey` + payload hash); concurrent same-key checkouts resolve to one sale (Postgres test coverage)

UI stock/availability checks are **advisory**. Payment is denormalized onto the sale row (no separate Payment table). Receipt identity is `SalesOrder.receiptNumber` (no separate Receipt table). Printing uses the browser print dialog.

Full transaction specification belongs in a dedicated integrity document; this brief only establishes that atomic sale+stock commit is implemented in code and covered by automated tests.

---

## 7. External integrations and dependencies

| Dependency | Purpose | Where used | Status | Limitations |
|------------|---------|------------|--------|-------------|
| PostgreSQL / Neon (intended) | System of record | Prisma | Implemented; hosting mapping per environment **Unknown** for CounterStock preview | Pooler + `DIRECT_URL` expected |
| Stripe | Org SaaS subscription | `/api/billing/*` | Code ready; keys optional | Not till payments |
| Resend | Auth email | `server/email/*` | Code ready; console fallback in dev | Production needs API key |
| Google OAuth | Alternate sign-in | `/api/auth/oauth/google/*` | Code ready; UI hidden without keys | Secrets server-only |
| Groq / OpenRouter | Optional import column mapping | catalogue import AI | Optional | Not required for core ops |
| `barcode-detector` 3.2.3 + `zxing-wasm` 3.1.6 | Camera barcode decode | `BarcodeCameraScanner` | Partially implemented | Default WASM from jsDelivr; **not self-hosted** (see §8) |
| `xlsx` | Spreadsheet import/export | catalogue/inventory import | Implemented | Sync; 500-row catalogue cap |
| Cloudinary (URLs) | Marketing/auth media | `next.config.ts`, brand assets | Present | Not product file storage |

**In-store payments vs SaaS billing:** Stripe upgrades the organization plan. Till tender (`CASH` / `MOBILE_MONEY` / `CARD`) is local sale metadata only.

---

## 8. Barcode scanning investigation

### What the implementation does

- Client component `components/scanning/BarcodeCameraScanner.tsx` dynamically imports `barcode-detector/ponyfill`, constructs `BarcodeDetector`, requests camera via `getUserMedia`, and polls `detect()` on the video element.
- Used from till (`TillWorkspace`), inventory, and product barcode UI.
- Manual entry fallback is always available in the scanner dialog.
- Product barcode **data** (CRUD/resolve) is separate and server-backed (`ProductBarcode`, `/api/catalogue/barcodes/resolve`).

### How WASM assets are resolved

- Installed: `barcode-detector@3.2.3` → dependency `zxing-wasm@3.1.6`.
- Package default `locateFile` maps `*.wasm` to  
  `https://fastly.jsdelivr.net/npm/zxing-wasm@3.1.6/dist/<variant>/<file>`  
  (confirmed in `node_modules/barcode-detector/dist/es/zxing-exported.js` and in built Next chunks).
- Application code **does not** call `prepareZXingModule` to override the path.
- No `.wasm` files under `public/`; local `.next` build output contained **0** `.wasm` files (JS ponyfill chunks are present).
- `next.config.ts` / `vercel.json` do not configure WASM asset hosting or CSP.

### Likely responsibility for live preview failure

**Absence of self-hosted ZXing WASM is a plausible cause** of camera decode failure on preview: the browser must fetch ~1 MiB WASM from jsDelivr at runtime. CDN blockages, CSP, network policy, or failed fetch would break decoding.

It is **not proven** to be the live cause without preview network/console evidence from this environment.

### Other plausible causes (evidence-supported)

| Cause | Support |
|-------|---------|
| Camera permission denied / no camera | Explicit UI states in scanner |
| HTTPS / secure-context requirements for `getUserMedia` | Browser platform behaviour |
| Silent decode failures | `detect()` errors are swallowed in the scan loop (“keep scanning”), so camera can appear **live** while never returning codes |
| Import/init failure | Caught → “Barcode decoding is unavailable…” |
| Self-hosting incomplete | No `prepareZXingModule` + no local WASM — matches stated incomplete work |

### What was and was not verified

| Verified in this investigation | Not verified |
|--------------------------------|--------------|
| Default CDN WASM URL in package + build chunks | Live CounterStock preview browser session |
| No self-hosted WASM in repo/build | Exact preview network failure mode |
| Unit tests only cover scan dedupe helpers (`lib/scanning/scan-session.test.ts`) | Camera/WASM integration or E2E |
| Manual entry path exists in UI | Operator workaround success on preview |

**Live preview scanning: not verified in this session.** Barcode camera scanning must not be advertised as operational until preview asset delivery and a browser smoke test succeed.

### Recommended next step (diagnostic / implementation)

1. On preview: open DevTools → Network; confirm whether `zxing_reader.wasm` (or equivalent) from jsDelivr returns 200.
2. If blocked/failed: self-host the **reader** WASM asset (the variant used by `barcode-detector` / `zxing-wasm/reader`) under a first-party path (e.g. `public/`) and configure the installed package’s supported asset-location override **before** scanner/`BarcodeDetector` initialization.
3. For the installed versions (`barcode-detector@3.2.3`, `zxing-wasm@3.1.6`), `prepareZXingModule` **is exported** from `barcode-detector/ponyfill` (re-export of `zxing-wasm/reader`). Its options type includes `overrides?: Partial<EmscriptenModule>`, and Emscripten’s `locateFile` is the documented hook for WASM URL override. Example shape to **validate in a dedicated implementation task** (not applied in this documentation pass):

   ```ts
   import { prepareZXingModule } from "barcode-detector/ponyfill";

   prepareZXingModule({
     overrides: {
       locateFile: (path, prefix) =>
         path.endsWith(".wasm")
           ? `/zxing/${path}` // first-party hosted reader wasm filename
           : `${prefix}${path}`,
     },
     // fireImmediately: true  // optional; returns Promise when true
   });
   ```

   Treat this as an **approach to be tested**, not a shipped fix. The ponyfill’s `BarcodeDetector` constructor already triggers module preparation internally, so overrides must be registered **before** `new BarcodeDetector(...)`. Initialization is cached/global for matching overrides (`equalityFn`); `purgeZXingModule` clears the cache. Distinct WASM variants (`reader` / `writer` / `full`) exist; this scanner path uses the **reader** build.
4. Surface persistent WASM load failures in the UI (do not only swallow `detect()` errors).
5. Re-test on the target tablet/phone browsers with camera permission granted.

---

## 9. Deployment and operating environment

| Environment | What is known | Classification |
|-------------|---------------|----------------|
| **Local development** | Docker Postgres 16 on host port 5435 (`docker-compose.yml`); `npm run dev:up`; `.env.example` documents `DATABASE_URL` / `DIRECT_URL` / `JWT_SECRET` | Implemented and verified (repo) |
| **Intended cloud shape** | Vercel app + Neon Postgres; build runs `prisma generate && prisma migrate deploy && next build` (`package.json`, `vercel.json`, `docs/DEPLOY.md`) | Documented; typical for this stack |
| **CounterStock preview** | Branch tracks `counterstock` remote; brand is Counterstock in `lib/brand.ts`. Specific Vercel project / Neon database / public URL mapping | **Unknown** — not independently verified here |
| **BKG Stock production** | `origin` remote and BKG-named deploy docs/health `service: "bkg-stock-app"` describe the older track | Distinct naming/docs; infra identity **Unknown** relative to CounterStock |

Health endpoint: `GET /api/health` (process + `SELECT 1`). No credentials, tokens, or connection strings are recorded in this brief.

Seed, demo reset, and Stripe bootstrap scripts exist for local/demo use; production seed/backup/rollback procedures are not fully documented as CounterStock-specific runbooks.

---

## 10. Current limitations

Material limitations supported by evidence:

1. **Camera barcode reliability** — depends on runtime CDN WASM; self-hosting not done; live preview unverified (§8).
2. **Printing** — browser print only; no native thermal/ESC/POS integration.
3. **In-store electronic payments** — reference methods only; no STK Push or card terminal SDK.
4. **eTIMS / fiscal compliance** — not implemented.
5. **Offline POS** — not implemented.
6. **Returns / voids / exchanges** — not implemented for POS.
7. **Role granularity** — OPERATOR is broad (stock, pricing, purchasing, till); no cashier-only role.
8. **Audit logging** — permission stub only.
9. **CI (repository)** — no GitHub Actions workflows (or other CI config files) found in the inspected repository; external CI outside this tree was not verified.
10. **Application monitoring** — no application-level Sentry or OpenTelemetry integration identified; logging is largely ad-hoc `console.*`. Hosting-provider or platform monitoring was **not independently verified**.
11. **Backup / recovery** — no app-owned verified runbook (provider defaults Unknown).
12. **Performance / concurrency** — receipt allocation serializes per store; no measured till latency targets filled in yet (`docs/engineering/EVIDENCE_LOG_SYSTEM_PROPERTIES.md`).
13. **Operational `organizationId` nullability** — Release 2 contracts pending.
14. **Catalogue import** — synchronous, max 500 rows per import.

These are current constraints, not commitments.

---

## 11. Quality and verification baseline

Figures below are from the **2026-11-01 discovery audit** unless noted. They were **not re-run** for this System Brief refinement. Safe non-mutating script inspection (`package.json`, `vitest.config.ts`, Postgres test headers) was used to clarify what each command covers.

| Evidence | Command / source | Reported result | Re-run for this doc? | Establishes | Does not establish |
|----------|------------------|-----------------|----------------------|-------------|--------------------|
| General Vitest suite | `npm run test` → `vitest run` (`include: **/*.test.ts`) | **85** files / **811** tests passed (discovery) | No | Unit/mocked domain coverage plus any Postgres-backed files that **did not skip** when DB was reachable | That every Postgres suite always executes; browser E2E; production behaviour |
| Postgres-backed suites under `npm test` | Same command; files such as `*.postgres.test.ts` typically **skip** cases when DB unreachable (`dbUnavailable` + `skip()`), rather than failing | Discovery run had local Postgres on `:5435`, so many PG suites **executed** and contributed to the 811 count | No | Domain invariants against real Postgres **when DB available** | Guaranteed CI/PG execution on every machine; load behaviour |
| POS idempotency (hard PG gate) | `npm run test:pos:pg` → `REQUIRE_POS_PG=1 vitest run server/pos/pos-checkout.idempotency.postgres.test.ts` | **2** tests passed (discovery) | No | Concurrent same-key checkout → one sale under Postgres | General suite health; other inventory races |
| TypeScript | `npm run typecheck` → `tsc --noEmit` | Passed (discovery) | No | Static type consistency of the TypeScript project | Runtime correctness; authz coverage |
| Browser E2E | — | **Not implemented** (no Playwright/Cypress in repo) | N/A | — | Till/camera workflows in a real browser |
| Performance / load | — | **Not implemented**; evidence-log timing table empty | N/A | — | Checkout latency or multi-till capacity |
| Formal security assessment | — | **Not completed** as a deliverable; isolation/auth unit tests exist | N/A | Targeted isolation/RBAC regressions in Vitest | Full threat model or penetration test |
| Live preview barcode | Manual browser on CounterStock preview | **Not verified** in System Brief work | N/A | — | Operational camera scanning on preview |

**Script nuance:** `npm run test` **includes** Postgres-named test files in the Vitest glob, but those files are written to **skip** (or, for POS idempotency without `REQUIRE_POS_PG`, skip) when the database is unreachable. Therefore a green `npm test` on a machine without Postgres does **not** prove the same PG coverage as the discovery environment. `test:pos:pg` is the explicit hard gate for POS idempotency.

**Interpretation:** Automated tests increase confidence in domain invariants (stock, idempotency, isolation) under the conditions above. They do **not** prove that a full till workflow works on a specific CounterStock preview host, that WASM loads in production browsers, or that operational SLOs are met.

---

## 12. Open questions and verification gaps

**Implementation / ops facts still open**

1. Exact CounterStock preview Vercel project and Neon database mapping (without exposing secrets).
2. Live barcode failure mode on preview (CDN WASM vs camera vs silent decode).
3. Timeline and ownership for M6/M7 nullable operational `organizationId` contracts.
4. Whether production will require CSP, CSRF tokens, raised JWT secret policy, and audit logging before client go-live.
5. Backup, restore, and rollback procedures for the CounterStock database and app deploy.
6. Measured checkout latency and concurrent-till targets for the intended shop sizes.

**Product / stakeholder decisions (not implementation facts)**

1. Printer expectation: browser print acceptable vs ESC/POS required.
2. Kenyan eTIMS requirements and timeline.
3. BD-1…BD-6 (discount policy, price override, returns, quantity policy already partly decided, M-Pesa STK, cashier role).
4. Final commercial product naming vs working “Counterstock” brand string.

---

## Related engineering notes

- Working evidence log: [`EVIDENCE_LOG_SYSTEM_PROPERTIES.md`](./EVIDENCE_LOG_SYSTEM_PROPERTIES.md)
- Phase hardening (POS): `docs/POS_PHASE1.md`, `docs/POS_PHASE2_QUANTITY.md` (note: older scope docs that deny a barcode **database** are outdated relative to `ProductBarcode`)

---

*End of System Brief.*
