# Technical Feasibility Validation — Consolidated Product and Service Catalogue Architecture

**Status: TECHNICAL VALIDATION — NOT IMPLEMENTATION APPROVAL**

This report validates whether the consolidated proposal can be implemented safely in the current CounterStock codebase. It does **not** authorize implementation.

**Product-decision reconciliation (2026-11-06):** Initial-release product decisions are recorded in `09-product-owner-decision-brief.md` and reflected in `04-consolidated-product-service-architecture-specification.md`. Those approvals **do not** close the technical safeguards or open prerequisites below. D-COUNTER is POS_FIRST (counter Service **writes** deferred); shared-reader compatibility **before SERVICE writes** remains mandatory. D-COUNTER-PRICE is **DEFERRED — NOT APPLICABLE TO INITIAL RELEASE**.

---

## 1. Document status and scope

| Item | Value |
|------|--------|
| Status | Technical validation only |
| Branch | `main` |
| Commit | `4cb0261966b2560098bbf8909fd1a6dae22c799b` (**matches** architecture baseline) |
| Working tree | Dirty (pre-existing Setup Agent / nav / schema / untracked `docs/architecture/` etc.). **Preserved; not cleaned.** |
| Prisma (package.json) | `prisma` / `@prisma/client` `^6.19.0` |
| Prisma (lockfile) | `6.19.3` (`package-lock.json` `node_modules/prisma`, `node_modules/@prisma/client`) |
| Generator | `prisma-client-js`; `binaryTargets = ["native", "rhel-openssl-3.0.x"]`; **no** `previewFeatures` (`prisma/schema.prisma` L6–10) |
| Scope of this file | Feasibility evidence; safeguards; open tech prerequisites |

### Documents reviewed (original validation)

| File | Present |
|------|---------|
| `04-consolidated-product-service-architecture-specification.md` | Yes (later reconciled for product decisions) |
| `01`–`07` companion docs | Yes |
| `09-product-owner-decision-brief.md` | Added after original validation; now authoritative for product outcomes |

---

## 2. Executive assessment

| Question | Answer |
|----------|--------|
| Technically feasible in this codebase? | **Yes**, if Prisma/SQL constraint patterns, composite org FKs, and read-path readiness are followed. |
| Product-owner decisions (initial release)? | **Settled** — see `09-…` / reconciled `04-…`. Not an implementation authorization. |
| Spec amendments from §4 of this report? | **Absorbed** into reconciled `04-…` (SQL ownership, reader gate, sequencing, D-DISC/D-CART-SVC, etc.). |
| Critical blockers to *implementation*? | Sequencing and schema-maintenance safeguards remain. Open prerequisites: rollout control (UNVERIFIED), SalesOrderLine composite org FK timing (UNVERIFIED/open). |
| May implementation start because decisions are approved? | **No** — requires a separate explicit instruction. |

**Verdict:** Option C remains **technically sound and implementable**. Product decisions for MVP are complete. **Do not** treat product approval as solving feature-flag availability, line-level org composite FKs, or as permission to ship SERVICE writes before Phases 3–4 readers/DB contract.

---

## 3. Validation findings

### 3.1 Prisma and PostgreSQL feasibility

#### What the proposal asks for

Nullable `skuId` / `serviceId`, persisted `lineKind`, exclusive-reference CHECK, partial unique indexes on `(orderId, skuId)` and `(orderId, serviceId)`.

#### What this project already does

| Pattern | Evidence | Classification |
|---------|----------|----------------|
| DB CHECK in raw SQL + schema comment | `StoreSkuSellPrice` unitPrice CHECK in `prisma/migrations/20261002100300_m4_store_sku_price_organization/migration.sql` L50–51; schema comment L828 | **CONFIRMED** |
| Composite FK org integrity | `StoreSkuSellPrice` / `ProductStoreConfiguration` in `prisma/schema.prisma` L838–855; migration M4 L42–48 | **CONFIRMED** |
| Partial unique index **not** expressible in Prisma schema | `SetupSession_organizationId_active_key` … `WHERE "status" NOT IN (...)` in `prisma/migrations/20261105120000_setup_agent_sessions/migration.sql` L115–117; Prisma model `SetupSession` has **no** matching `@@unique` (`schema.prisma` L943–966) | **CONFIRMED** |
| Prisma preview features for partial indexes | Generator has empty/no `previewFeatures` (L6–10) | **CONFIRMED** |
| Current line uniqueness | `SalesOrderLine` `@@unique([orderId, skuId])` L735 — full unique, Prisma-managed | **CONFIRMED** |

#### Feasibility conclusions

1. **CHECK for exclusive refs:** Feasible via **raw SQL migration** + schema comment, matching M4/M8b/M10 style. Prisma 6.19.3 in this repo does not currently use native `@@check` in the schema. **CONFIRMED** project pattern.

2. **Partial unique indexes:** Feasible the same way as Setup Agent: create in `migration.sql` with `WHERE … IS NOT NULL`. They **must not** be declared as ordinary `@@unique` in `schema.prisma`, or Prisma will emit a **non-partial** unique that conflicts with nullable FKs / multiple null `skuId` rows. **CONFIRMED** drift risk.

3. **Maintaining partial indexes safely in *this* project:**
   - Own the index in hand-written SQL under `prisma/migrations/`.
   - Document in schema comments that uniqueness is SQL-owned.
   - Treat `prisma db pull` / regenerate as **unsafe** for these indexes without a manual reconcile step (SetupSession already diverges schema vs SQL). **CONFIRMED** for SetupSession; **INFERRED** same risk for SalesOrderLine partials.
   - When replacing `@@unique([orderId, skuId])`, migration must `DROP` the Prisma unique constraint/index **before** adding partials, and remove the `@@unique` from the schema in the same change set.

4. **Nullable `skuId` alone is insufficient:** PostgreSQL UNIQUE allows multiple NULLs, so keeping a full `@@unique([orderId, skuId])` after nullability would allow multiple SERVICE lines but would **not** enforce `(orderId, serviceId)` uniqueness. Partial unique on `serviceId` remains mandatory. **CONFIRMED** (Postgres NULL unique semantics + current constraint shape).

5. **`lineKind` enum:** Feasible as a Prisma enum + column with default `PRODUCT` for backfill — consistent with existing enum usage. Prefer persisted discriminant **and** CHECK (proposal already leans this way). **CONFIRMED** feasible.

**No Prisma preview feature is required** if the project continues the established raw-SQL constraint pattern. Claiming “Prisma supports partial indexes natively in schema” would be incorrect for this repo’s configuration.

---

### 3.2 Service, Store, and Organisation integrity

#### Current enforcement pattern (**CONFIRMED**)

`Store` and catalogue entities expose `@@unique([id, organizationId])` (e.g. Store L320, Product L457, Sku L483). Store-scoped price/config rows carry `organizationId` and use **composite FKs**:

```text
StoreSkuSellPrice.store → Store(id, organizationId)
StoreSkuSellPrice.sku   → Sku(id, organizationId)
```

M4 migration aborted if store and SKU orgs diverged (migration SQL L9–16).

#### Can Org A’s service be priced for Org B’s store?

| Layer | Without composite FKs | With composite FKs (Recommended) |
|-------|----------------------|----------------------------------|
| Database | **Permitted** if only `storeId` + `serviceId` FKs | **Prevented** — `organizationId` must match both Store and Service |
| Application | Can validate, but missable | Defense in depth |

**CONFIRMED:** single-column FKs alone do **not** enforce cross-entity org alignment (why M4 introduced composites).

#### Least disruptive approach (**Recommended technical**)

Mirror `StoreSkuSellPrice` / `ProductStoreConfiguration` exactly:

1. `Service` with `organizationId` + `@@unique([id, organizationId])` + `@@unique([organizationId, code])`.
2. `StoreServiceSellPrice` / `StoreServiceConfiguration` with `organizationId`, composite FKs to `Store(id, organizationId)` and `Service(id, organizationId)`.
3. Positive `unitPrice` CHECK via raw SQL (parity with M4).

Duplicated `organizationId` is **intentional denormalization** already used by the project; consistency risk is controlled by composite FKs, not by omitting the column. Application validation remains required for authz but is **not** a substitute for DB enforcement. **CONFIRMED** pattern; **INFERRED** same should apply to Service.

`SalesOrderLine.serviceId` should FK to `Service` with `onDelete: Restrict` (parity with Sku). Whether the line also needs a composite org FK depends on whether `SalesOrderLine.organizationId` becomes required — today it is nullable Expand(M5). **UNVERIFIED** whether Release-2 org contract on sales lines will land before Service work; until then, org checks at checkout (existing SKU pattern) remain necessary. **INFERRED** from nullable `SalesOrderLine.organizationId` L723–724.

---

### 3.3 Counter-order and historical read compatibility

#### Shared readers that assume every line has a SKU (**CONFIRMED**)

| Path | File / symbol | Failure mode if SERVICE line written first |
|------|---------------|-----------------------------------------------|
| Order detail API | `server/orders/order-queries.ts` `getOrderDetail` L166–196 | `include: { sku: … }` then `line.sku.code` / `line.sku.product.name` — null sku → runtime failure |
| Order detail UI | `components/orders/OrderDetailView.tsx` L287, L374–380, L406–465 | Assumes `warehouseName`, `skuId`, `skuCode`, `productName`; maps into `PosReceipt` with required `skuId` |
| POS receipt by number | `server/pos/pos-queries.ts` `getPosSaleByReceipt` L159–189 | Same sku include + property access |
| POS receipt component | `components/pos/PosReceipt.tsx` L7–14, L67–68 | `PosReceiptLine.skuId` required; React `key={line.skuId}` |
| Till cart/receipt mapping | `components/pos/TillWorkspace.tsx` CartLine / receipt build ~L40–50, L418+ | SKU-only cart identity |
| Overview top products | `server/overview/overview-dashboard-query.ts` L566–592 | `line.skuId`, `line.sku.code`, `line.sku.product.name` |
| Counter create UI | `components/orders/OrderWorkspace.tsx` L38, L156–162 | Write path SKU-only (deferrable) |

Order list mapping in `order-queries.ts` also exposes `warehouseId` as non-optional in DTOs (detail L208–209 uses `row.warehouse.name` — **null warehouse breaks** service-only orders even before line typing).

#### Rollout implication (**CONFIRMED** requirement)

> Typed POS checkout must not begin writing SERVICE lines until every relevant shared order-reading path can safely handle them.

Counter **write** support may lag. Counter **read** of POS-created mixed/service orders uses the **same** `getOrderDetail` / `OrderDetailView` / overview paths — therefore **read compatibility is a hard prerequisite to enabling SERVICE writes**, not a Phase-4 nice-to-have.

The consolidated spec §18 Phase 3 (“POS mixed sale”) mentions receipt/history but understates that **orders workspace + overview + PosReceipt types** must ship in the same readiness gate. **INFERRED** gap vs required sequencing.

---

### 3.4 Order-level discount behaviour

#### Current behaviour (**CONFIRMED**)

| Aspect | Implementation |
|--------|----------------|
| Discount location | Order-level only: `SalesOrder.discountAmount` (schema); no line discount columns |
| POS validation | `assertPosDiscountAllowed(discount, subtotal)` in `server/pos/pos-discount-policy.ts` — discount ≤ subtotal |
| Checkout math | `subtotal = Σ(qty × unitPrice)`; `grandTotal = subtotal − discountAmount` (`pos-checkout.ts` / queries) |
| Receipt | Shows subtotal, optional discount row, grand total (`PosReceipt.tsx` L85–90) |
| Overview revenue | `orderGrandTotal(lines, discountAmount)` = line sum − order discount (`overview-dashboard-query.ts` L148–159, L541–543) |
| Overview “top products” | **Pre-discount** line gross: `qty × unitPrice` per SKU (L577–591) — does **not** allocate order discount onto lines |

No code path allocates order discount across lines. **CONFIRMED.**

#### Mixed product/service impact

| Metric | Safe approach without new formula |
|--------|-----------------------------------|
| Payment / receipt grand total | Unchanged: all lines’ gross − order discount |
| Product gross / service gross | Sum `qty × unitPrice` filtered by `lineKind` (**pre-discount**) |
| Order discount reporting | Keep as **order-level** figure |
| “Net product revenue” after discount | **Not defined today** — introducing allocation would be new product behaviour |

#### Recommendation

**Retain order-level discount reporting only** for MVP. Publish product and service **gross** (pre-discount) separately; publish discount and net **once** at order/payment level.

Do **not** invent a proportional allocation formula in the architecture unless product owners explicitly require category-level **net** revenue. Allocating the same discount into both product and service nets would double-count the discount against category totals — the failure mode the task warns about.

**DECISION REQUIRED (D-DISC):** Confirm order-level-only discount reporting for mixed tickets (Recommended) vs require an explicit allocation policy (out of current implementation evidence).

---

### 3.5 Duplicate cart lines and idempotency

#### Current product behaviour (**CONFIRMED**)

| Layer | Rule |
|-------|------|
| Till UI | Re-selecting same SKU **increments quantity** on one cart line (`TillWorkspace.tsx` L161–173) |
| Checkout normalize | Duplicate `skuId` in payload → `ORDER_DUPLICATE_SKU` (`pos-checkout.ts` ~L109–112) |
| DB | `@@unique([orderId, skuId])` |
| Idempotency hash | Canonical lines `{ skuId, quantity }` sorted by `skuId` (`server/pos/pos-idempotency.ts` L4–20) |

#### Service equivalence

Proposed DB uniqueness `(orderId, serviceId)` matches product semantics: **at most one line per service per order**.

**Recommended technical rule (align with products):**

- Cart: consolidate repeated service selections by increasing `quantity` on one `SERVICE` line.
- Checkout: reject duplicate `serviceId` in one payload (mirror `ORDER_DUPLICATE_SKU`).
- Persistence: one row per `(orderId, serviceId)`.

Separate physical lines for the “same” service would **conflict** with the proposed unique constraint unless the uniqueness rule is abandoned. **CONFIRMED** interaction.

#### Idempotency risks (**CONFIRMED** / **INFERRED**)

| Risk | Detail |
|------|--------|
| Hash must include kind + ids | Current hash only knows `skuId`. SERVICE-only or mixed carts need `{ kind, skuId\|serviceId, quantity }` (or equivalent). Otherwise distinct carts can collide or mismatch detection fails. |
| Sort key | Sorting only by `skuId` breaks when `skuId` is absent. Sort by `(kind, skuId \|\| '', serviceId \|\| '')` or similar. |
| Line order | Sorting already neutralizes order; keep sorting after typed normalization. |
| Legacy vs typed | Dual-window: hashing must treat legacy `{skuId}` as PRODUCT consistently. |

**DECISION REQUIRED (D-CART-SVC):** Confirm consolidate-by-quantity for services (Recommended) vs allow multiple lines per service (would require dropping/changing unique constraint — not Recommended).

---

### 3.6 Migration and deployment sequencing

#### Hard facts (**CONFIRMED**)

- `SalesOrderLine.skuId` is non-null + required FK + full unique.
- `SalesOrder.warehouseId` is non-null + required FK.
- Deployed app code assumes both.
- Expand/contract is already the project’s org-expand style (M4 comments, nullable Expand columns).

#### Safe sequence (Recommended technical)

| Step | Action | Coordination |
|------|--------|--------------|
| 1. DB expand | Add Service (+ category/config/price) tables with composite FKs; add `lineKind` default `PRODUCT`; add nullable `serviceId` (no writers yet); add snapshot columns if approved; **do not** null `skuId` or `warehouseId` yet | Migration-only; old app compatible |
| 2. Backfill | `UPDATE … SET lineKind = 'PRODUCT' WHERE skuId IS NOT NULL` | Same migration or immediate follow-up; verify zero null sku rows |
| 3. App compatibility deploy | Null-safe order/POS/overview/receipt readers; typed DTOs; warehouse optional in **types** but writers still always set warehouse | **Feature flag off** for SERVICE writes; **mandatory before step 5** |
| 4. Constraint prepare | Add CHECK (exclusive refs) allowing only PRODUCT shape initially; add partial unique on `(orderId, serviceId)` (empty set); plan drop of full `(orderId, skuId)` unique | Careful SQL; may split migrations |
| 5. Enable typed POS writes | Flag on: SERVICE lines + conditional warehouse; extend idempotency | Only after step 3 verified in production/staging |
| 6. Nullability contract | Make `skuId` nullable; replace full unique with partial `(orderId, skuId) WHERE skuId IS NOT NULL`; make `warehouseId` nullable; enforce CHECK for both kinds | Requires app that never assumes non-null warehouse/sku on all rows |
| 7. Remove obsolete assumptions | Tighten APIs; deprecate legacy product-only payload later | Contract phase |

**Atomic single-deploy is unsafe.** Steps 1→3 can precede SERVICE traffic; step 5 must not precede step 3; step 6 must not precede apps that tolerate nulls.

Feature-flag (or equivalent) control is **required** for step 5. **CONFIRMED** need from dual-write risk; flag mechanism itself **UNVERIFIED** as an existing platform primitive in-repo (consolidated spec assumes one — treat as implementation prerequisite).

---

## 4. Required specification amendments — disposition

The amendments below were mandatory for a coherent approval package. They are **now reflected** in the reconciled `04-…` specification. This section is retained as an audit trail.

| # | Amendment | Disposition |
|---|-----------|-------------|
| A1 | SQL-owned CHECK + partial uniques; remove full `@@unique([orderId, skuId])` when replaced; introspection drift | **Absorbed** into reconciled `04-…` §8.3 / §16 |
| A2 | Composite org FKs for Service store config/price | **Absorbed** into `04-…` §6 |
| A3 | Shared-reader gate before SERVICE writes | **Absorbed**; reinforced by approved D-COUNTER POS_FIRST (writes deferred; reads mandatory) |
| A4 | Order-level discount + category pre-discount gross | **Absorbed**; product outcome D-DISC ORDER_LEVEL_GROSS |
| A5 | Consolidate Service cart lines + typed idempotency | **Absorbed**; product outcome D-CART-SVC CONSOLIDATE |
| A6 | Phase 4 DB contract before SERVICE writes | **Absorbed** into `04-…` §16 |
| A7 | D-DISC / D-CART-SVC in register | **Absorbed**; both **APPROVED** |
| A8 | Feature flag / rollout control UNVERIFIED | **Still open** as implementation prerequisite |

---

## 5. Product decisions vs remaining technical open items

### 5.1 Product decisions (initial release) — settled elsewhere

See `09-product-owner-decision-brief.md`. Fifteen initial-release decisions are **APPROVED** as recorded there; **D-COUNTER-PRICE** is **DEFERRED — NOT APPLICABLE TO INITIAL RELEASE**.

Approved warehouse rules that feasibility must continue to honour:

- **D-WH:** service-only → `warehouseId` may be null (requires Phase 4 nullability **before** such writes).
- **D-WH-PRODUCT:** any PRODUCT line → warehouse required.

Approved counter rule that must not weaken this report:

- **D-COUNTER POS_FIRST:** deferring counter Service **writes** does **not** defer shared-reader compatibility for POS-created SERVICE/mixed/null-warehouse orders.

### 5.2 Still open — technical / implementation prerequisites (not solved by product approval)

| Item | Classification | Notes |
|------|----------------|-------|
| Rollout control (feature flag or equivalent) | **UNVERIFIED** in-repo | Required before Phase 6 SERVICE enablement |
| `SalesOrderLine` composite org FK to Service/Sku | **Open** | Line `organizationId` still nullable Expand M5; app validation required until/unless DB enforces |
| Prisma vs SQL ownership of partial uniques / CHECK | **CONFIRMED** project pattern | Must be followed at implementation; specified, not “solved by approval” |
| Shared readers today assume sku + non-null warehouse | **CONFIRMED** gap vs target | Phase 3 work remains before SERVICE writes |
| Current schema required `skuId` / `warehouseId` | **CONFIRMED** | Phase 4 contract remains before service-only / SERVICE lines |

---

## 6. Implementation readiness assessment (reconciled)

### Documentation / design readiness

| Item | State |
|------|--------|
| Spec amendments A1–A7 | Absorbed into reconciled `04-…` |
| Initial-release product decisions | Settled in `09-…` |
| Implementation authorization | **Not granted** |

### Technical blockers before coding (if separately authorized)

1. Execute SQL-owned CHECK + partial uniques correctly; remove conflicting Prisma full unique.
2. Deploy shared readers (including null warehouse) before SERVICE writes.
3. Complete Phase 4 nullability contract before service-only or SERVICE line persistence.
4. Honour D-CART-SVC, D-DISC, D-SNAP, D-WH, D-WH-PRODUCT in checkout/reporting design.
5. Establish rollout gate (flag or staged deploy) — still UNVERIFIED as existing infra.

### May implementation start now?

| Path | Assessment |
|------|------------|
| Start because product decisions are approved | **No** |
| Start after separate explicit implementation instruction + prerequisites above | **Yes (then)** |

---

## 7. Evidence index

| Topic | Path | Notes |
|-------|------|-------|
| Prisma version | `package.json` L31–35, L60; `package-lock.json` @prisma/client & prisma `6.19.3` | No previewFeatures |
| Generator | `prisma/schema.prisma` L6–10 | |
| SalesOrder / Line | `prisma/schema.prisma` L670–737 | Required warehouseId, skuId; unique orderId+skuId |
| Composite price FKs | `prisma/schema.prisma` L829–868; migration `20261002100300_m4_…` | Org integrity pattern |
| CHECK pattern | M4 / M8b / M10 migrations | Raw SQL |
| Partial unique precedent | `prisma/migrations/20261105120000_setup_agent_sessions/migration.sql` L115–117 vs `SetupSession` model | Schema omits partial unique |
| POS checkout / stock skip | `server/pos/pos-checkout.ts` | sku lines; stocked-only inventory |
| Idempotency | `server/pos/pos-idempotency.ts` L4–26 | skuId sort/hash |
| Discount policy | `server/pos/pos-discount-policy.ts` | Order-level cap |
| Cart consolidate | `components/pos/TillWorkspace.tsx` L161–173 | |
| Order detail | `server/orders/order-queries.ts` `getOrderDetail` | sku include |
| POS receipt query | `server/pos/pos-queries.ts` `getPosSaleByReceipt` | sku include |
| Receipt UI | `components/pos/PosReceipt.tsx` | skuId required |
| Order UI | `components/orders/OrderDetailView.tsx` | warehouse + sku assumptions |
| Counter create UI | `components/orders/OrderWorkspace.tsx` | SKU write path |
| Overview | `server/overview/overview-dashboard-query.ts` | orderGrandTotal vs topProducts gross |
| Counter validations | `lib/validations/order.ts` | warehouseId required |
| POS validations | `lib/validations/pos.ts` | skuId lines; optional warehouse |

---

---

## 8. Reconciliation note

| Date | Change |
|------|--------|
| 2026-11-06 | Original validation (product decisions pending; amendments required before approval). |
| 2026-11-06 | **Reconciled against approved product decisions:** executive assessment and §§4–6 updated; findings in §3 retained as evidence. Product approval does **not** authorize implementation or close open technical prerequisites (feature-flag UNVERIFIED; SalesOrderLine org FK open; reader/DB gates still required). D-COUNTER POS_FIRST does not weaken shared-reader requirements. D-COUNTER-PRICE remains deferred. |

*Technical validation only. Product decisions settled separately. Implementation not authorized.*
