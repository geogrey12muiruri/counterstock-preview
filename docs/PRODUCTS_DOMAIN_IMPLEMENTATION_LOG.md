# Products Domain — Implementation Log

Implements `docs/PRODUCTS_DOMAIN_IMPLEMENTATION_PLAN.md` against
`docs/PRODUCTS_DOMAIN_SPECIFICATION.md`.

## Phase 0 — Baseline (2026-10-02)

| Item | Result |
|---|---|
| Baseline commit | `44a77857` ("Link Powered by BKG to the company website on auth pages."). Working tree dirty: 106 entries (prior UI work, uncommitted) |
| Database | PostgreSQL `bkg_stock` at `localhost:5435` (development). Reachable. |
| Migrations | 19 applied, "Database schema is up to date" |
| Prisma schema | in sync with migrations, except pre-existing drift: `Product_name_idx` exists in the DB but not in `schema.prisma` |
| Typecheck (`tsc --noEmit`) | pass |
| Tests (`vitest run`) | 66 files / 544 tests pass. Postgres-backed tests run (not skipped) against the dev DB. |
| Lint (`eslint .`) | 2,983 errors, of which 2,974 are in `.vercel/output` (build artifacts) and 4 in `.kilo/worktrees` (foreign worktrees). Five pre-existing source errors: `next-env.d.ts`; `server/catalogue/product-hub-query.test.ts:87` (unused `can`); `server/identity/auth-service.ts:346` (prefer-const); `server/orders/order-commands.ts:97` (unused `authorizeStockWrite`); `server/tenancy/store-access.isolation.test.ts:103` (unused `mockStore`). Not fixed unless touched by this work. Source lint is run as `npx eslint app components lib server prisma` going forward. |
| Local data | 8 orgs, 8 stores, 4 products/SKUs, 1 category, 3 balances, 3 movements, 0 order/PO/transfer lines, 0 prices, 0 mapping profiles; 0 cross-org violations |

## Phase 1 — Tenant context (T0.4, T1.1, T1.2, T1.3)

- `server/catalogue/catalogue-errors.ts`: shared error codes; `CatalogueFailure = { ok:false, status, code, error }`.
- `server/catalogue/catalogue-context.ts`: `resolveCatalogueContext(actor, { storeId, explicitOrganizationId?, need })`.
  The store is the only organization source, and the cookie is never read (a unit test fails if `cookies()` is called).
  No store → 400 `STORE_REQUIRED`; an inaccessible, foreign or unknown store → 404 `STORE_NOT_FOUND`;
  an explicit org that differs from the store's org → 409 `ORGANIZATION_MISMATCH`; a missing permission → 403 `FORBIDDEN`.
- `server/catalogue/catalogue-http.ts`: route helpers; every catalogue error response is `{ error, code }`.
- All 20 resolution paths migrated (products, store configs, categories, import, preview, export, hub, mapping profiles, onboarding).
  `storeId` is now required on every catalogue mutation body and on `GET /api/catalogue/categories`.
  `createProduct` takes `{ storeId, enableForStore }` instead of `enableForStoreId`.
- Removed `requireCatalogueOrganization`, `requireCatalogueWrite`, `assertStoreOwnsCatalogueOrg` and the unused loaders.
  `rg "requireOrganizationContext|requireCatalogueOrganization" server/catalogue` returns nothing.
- Onboarding: the cookie-equality 409 is removed. The route accepts an optional `organizationId` assertion, and a mismatch returns 409 `ORGANIZATION_MISMATCH`.
- UI callers (`useProductTableState`, `CategoryTable`, `useProductImportFlow`, products/categories pages) pass the workspace `storeId`.
- Deferred, with reason: T1.2(j) cookie re-sync in `requireWorkspaceContext`. Setting cookies during Server Component render is not allowed in Next.js 15, and the catalogue no longer reads the cookie.
  Pre-existing latent defect, recorded and not fixed: `require-workspace-store.ts:58–59` already sets cookies during render on the single-store path.
- Verification: tsc clean; vitest 67 files / 568 tests pass (including the Postgres onboarding suite against the dev DB); source lint shows only the 4 pre-existing errors.

## Phase 2 — Database integrity, Release 1 (expand)

Migration SQL is written by hand and applied to the dev DB with `npx prisma migrate deploy`.
`migrate dev` is not used because it offers a reset over the pre-existing `Product_name_idx` drift.
After each migration the drift check (`prisma migrate diff --from-schema-datasource … --to-schema-datamodel …`)
must show only `DROP INDEX "Product_name_idx"`. The 15 read-only pre-checks all returned 0 before Phase 2 started.

| Migration | Change | Destructive? | Dev validation | Tests |
|---|---|---|---|---|
| M1 `20261002100000_m1_composite_fk_targets` | Unique `(id, organizationId)` on `Store` and `Sku` (targets for composite FKs) | No (additive indexes) | Applied; drift = `Product_name_idx` only | pass |
| M2 `20261002100100_m2_warehouse_organization_expand` | `Warehouse.organizationId` nullable, backfilled from `Store`; unique `(id, storeId)`; index on `organizationId`. Pre-check raises if a warehouse has no store; post-check raises if any NULL remains | No (add column + backfill) | 9 warehouses, 0 NULL, 0 mismatched with store org; drift = `Product_name_idx` only | tsc clean; 67 files / 568 tests; lint = 4 pre-existing |

| M3 `20261002100200_m3_product_store_config_organization` | `ProductStoreConfiguration.organizationId` NOT NULL (backfilled from Product, pre-checked against Store); single-column FKs replaced by `(productId, organizationId) → Product` RESTRICT and `(storeId, organizationId) → Store` CASCADE; index on `organizationId` | Drops two FKs, each replaced by a stricter composite FK in the same transaction; no data change | 4 rows, 0 NULL, 0 mismatched; drift = `Product_name_idx` only | pass |
| M4 `20261002100300_m4_store_sku_price_organization` | `StoreSkuSellPrice.organizationId` NOT NULL (backfilled from Sku); composite FKs to Sku and Store; CHECK `StoreSkuSellPrice_unitPrice_positive` (`unitPrice > 0`). Aborts on any mismatch or non-positive price, never rewrites | Same pattern as M3 | 0 rows; constraints present; drift = `Product_name_idx` only | pass |

| M5 `20261002100400_m5_operational_organization_expand` | Nullable `organizationId` on InventoryBalance, StockMovement, SalesOrder(+Line), PurchaseOrder(+Line), StockTransfer(+Line); nullable `StockTransfer.storeId`. Backfilled from Store via the warehouse or parent document. Pre-checks abort on cross-store transfers and on any SKU whose org differs from the owning store's org | No (add columns + backfill) | 3 balances, 3 movements, 0 documents; 0 NULL everywhere; drift = `Product_name_idx` only | pass |
| M8a `20261002100500_m8a_is_stockable_verify` | Verification gate only: aborts if `isStockable <> (type = 'stocked')` | No | 0 mismatches | pass |
| M8b `20261002100600_m8b_is_stockable_check` | CHECK `Product_isStockable_matches_type` | No | constraint present | pass |

Manual down scripts for the full migrations are in `prisma/rollbacks/` (not applied by Prisma).
Rollback for the expand and CHECK migrations: M5, drop the added columns; M8b, `ALTER TABLE "Product" DROP CONSTRAINT "Product_isStockable_matches_type"`; M8a has no schema effect.
Production preflight (read-only) for Release 1: `prisma/verification/r1_preflight.sql`. Every count must be 0 before deploying; on the dev DB all 15 are 0.

**Deviation (M8a).** The plan's M8a was `UPDATE Product SET isStockable = (type='stocked')`. That would silently change gate outcomes
for any mismatched production product, which is automatic remediation under the production safety rule. M8a is therefore a verification
gate that aborts with a report query; affected rows need an explicit business decision. Locally there are 0 mismatches, so the result is identical.

M5 code (every insert site writes the org):
- Raw SQL `InventoryBalance` inserts in `apply-stock-change.ts` and `reserve-stock.ts` derive `organizationId` in SQL from Warehouse → Store.
- `applyStockChange` locks with `FOR UPDATE OF b` joined to Store and writes the movement's `organizationId` from it.
- `createOrder`, `updateDraftOrder`, `createPurchaseOrder`, `updateDraftPurchaseOrder`, `createTransfer` (also writes `storeId`) and `updateDraftTransfer` write `organizationId` on documents and lines.
- Seed and Postgres test fixtures updated. Mocked command tests now assert the org is written.
- Real-DB tests prove `applyStockChange` and `lockInventoryBalance` write the store org on new balances and movements.

M8 code (write side of T2.3): `isStockable` is derived from `type` on create (`createProductBodySchema`) and update (`updateProduct`).
A client value that contradicts `type` is rejected with 400 `VALIDATION_FAILED` instead of being coerced. Read-side removal is Phase 4.

Phase 2 verification: tsc clean; vitest 68 files / 578 tests (Postgres suites executed); source lint = 4 pre-existing errors;
`prisma migrate status` = 26 migrations, up to date; drift = pre-existing `Product_name_idx` only (M16).

M3 code: `store-config-service.ts` upsert writes `organizationId`; the nested PSC create in `createProduct` and the seed inherit it from the parent product; the seed's upsert writes it.
The onboarding Postgres test that fabricated a cross-org PSC now asserts the DB rejects it (`P2003`).

M4 code: `setStoreSkuPrice` writes `organizationId` from the store and returns 400 for `unitPrice <= 0` before any write; `setStoreSkuPriceBodySchema` uses `positiveMoney`; the Hub price input has `min=0.0001`.
Order-line price rules (`lib/validations/order.ts` still allows 0) are Phase 8.

New `server/db/organization-integrity.postgres.test.ts` (now 8 tests): the DB itself rejects cross-org PSC and price rows (whichever org is claimed),
zero or negative prices, and `isStockable` contradicting `type`; real `applyStockChange` / `lockInventoryBalance` write the store org.

M2 code: every warehouse insert writes `organizationId` (`warehouse-service.ts`, nested create in `store-service.ts`, `prisma/seed.ts`, Postgres test fixtures). NOT NULL is deferred to the Release 2 contract migration.

## Phase 4 — `type` authoritative (T2.3)

Behaviour-preserving: the M8b CHECK guarantees `isStockable = (type = 'stocked')`, so each replacement is exact.
Gate semantics for non-stocked products (D-2: sellable and purchasable without inventory) are Phase 6.

- `GateContext.isStockable` removed; the physical gate blocks `productType !== "stocked"` (`SKU_NOT_STOCKABLE`).
- `isStockable` removed from the SKU selects and gate objects in `inventory-commands.ts`, `order-commands.ts`, `purchase-order-commands.ts`, `transfer-commands.ts`; from the unused select in `inventory-import-service.ts`; and from the `inventory-balance-queries.ts` and `overview-dashboard-query.ts` filters (they already filtered `type: "stocked"`).
- SKU pickers (`app/workspace/{orders,purchasing,transfers}/page.tsx`) filter `type: "stocked"`. Widening orders and purchasing to non-stocked products ships with the Phase 6 gates.
- Product Hub: `isStockable` removed from `ProductHubIdentity` and the "Flags" line (Type is already shown). `ProductRow` (UI) no longer declares it.
- `ProductListRow.isStockable` is kept as a compatibility API field computed from `type` (removed with the column in M15).
- Fixtures: `isStockable` removed from the gate-related mocks. The gate test now covers every mutation kind for `non_stocked`.
- Acceptance check: `rg isStockable server lib components app` (excluding tests) shows only `lib/validations/catalogue.ts` and `product-service.ts`.
  **Deviation:** the plan drops the field from the create/update schemas. Here it stays optional so that a value contradicting `type` gets 400 instead of being silently stripped.
- Verification: tsc clean; vitest 68 files / 578 tests; source lint = 4 pre-existing errors. No schema change.

## Phase 5 — SKU code lock (T2.1)

- Domain-owned usage contracts (bulk, any document status):
  - `skuIdsReferencedByStockMovements` in new `server/inventory/inventory-queries.ts`
  - `skuIdsReferencedBySalesOrders` in `order-queries.ts`
  - `skuIdsReferencedByPurchaseOrders` in `purchase-order-queries.ts`
  - `skuIdsReferencedByTransfers` in `transfer-queries.ts`
- `server/catalogue/sku-usage.ts` aggregates them (`findUsedSkuIds`, `isSkuUsed`), running sequentially because the client may be a transaction. Prices and PSCs do not lock a SKU.
- `server/catalogue/sku-lock.ts`: `lockSkusForUpdate` does `SELECT … FOR UPDATE` with ids sorted.
- `changeSkuCode` runs in one transaction: lock the SKU, re-read the product status (400 `PRODUCT_NOT_EDITABLE`), check usage (409 `SKU_CODE_LOCKED`), then update (unique violation → 409 `SKU_CODE_TAKEN`). It is the only production writer of `Sku.code`.
- Error code renamed `SKU_LOCKED` → `SKU_CODE_LOCKED` to match the plan (it was unused).
- `ProductListRow.skuLocked`: computed in bulk by `listProducts`; `false` on create; computed on update. The edit panel shows the SKU read-only with a lock hint. The existing save flow already surfaces a server 409 and makes no optimistic update.
- Tests:
  - `product-service.test.ts`: lock is taken before the usage check, a used SKU gets 409 with no write, status is re-checked under the lock, duplicate code gets 409.
  - New `sku-lock.postgres.test.ts` (11 tests, real DB):
    - unused SKU changes; a price or PSC alone does not lock
    - a movement and DRAFT/CANCELLED sales, purchase and transfer lines each give 409 and `skuLocked = true`
    - both race orderings: a first use in flight blocks the change, which then refuses; a change in flight blocks the first use until commit
  - **Negative control:** with the lock disabled, the first race test fails (the code changed after a use committed). This confirms the test detects the race.
- The plan's line-table `skuId` indexes already existed (`@@index([skuId])` on all three), so no migration was needed.
- Verification: tsc clean; vitest 69 files / 592 tests; source lint = 4 pre-existing errors; migrations up to date.

## Phase 6 — Commitment gate vs physical gate (T3.1–T3.6)

- New `server/catalogue/commitment-eligibility.ts`:
  - `evaluateCommitment` / `assertCommitmentAllowed(db, {organizationId, storeId, skuIds, operation, lock})` for `sale | purchase | transfer | stock_in`, using the plan §6.1 rules and codes (`PRODUCT_STATUS_BLOCKED`, `NOT_SELLABLE`, `NOT_PURCHASABLE`, `NOT_STOCKED`, `STORE_NOT_ENABLED`, `STORE_SALES_DISABLED`, `STORE_PURCHASING_DISABLED`). It returns each SKU's product type.
  - `loadSkuProductState` gives type and status for execution paths.
- `sku-lock.ts`: `lockSkusForShare` (`FOR SHARE`, ids sorted). Lock order is always Sku → InventoryBalance.
- `assertMutationAllowed`, `GateContext` and `gateFromCtx` are deleted. The new `assertPhysicalMutationAllowed(direction, ctx)` checks warehouse active, `type = stocked`, and no decrease for draft. It does no lifecycle or PSC check.
- Command matrix (plan §6.2):
  - Draft create/update (orders, purchase orders, transfers) run the commitment gate without a lock.
  - Confirm, PO order and transfer ship are authoritative, with `lock: "share"`.
  - `orderPurchaseOrder` now has the gate (it was missing) and a warehouse-active check.
  - Fulfil, PO receive, transfer receive and cancel restock use the physical gate only (D-1). Fulfil no longer re-runs the sale gate, so a discontinued product's confirmed order completes.
  - Non-stocked lines (D-2) skip opening, reservation and movement at confirm, fulfil and cancel. PO receive records the receipt line with no movement.
  - Opening, manual receive and adjust up use `stock_in` under the share lock, read after the lock.
  - Adjust down needs only the physical gate. `setTo` reads `stock_in` eligibility before the balance lock and enforces it in `assertDelta` once the direction is known.
  - Transfers are single-store, so one PSC check covers both warehouses.
- The old codes `SKU_NOT_ENABLED` and `SKU_NOT_PURCHASABLE` remain only in inventory import row errors. No UI matched on the old gate codes.
- UI: the order and purchasing SKU pickers include non-stocked products. In the order picker, non-stocked SKUs carry no availability and are always listed; stocked SKUs still need available > 0. The transfer picker stays stocked-only.
- Tests:
  - New `inventory-commands.test.ts` physical-gate matrix.
  - Mocked command suites assert gate operation, lock use, no gate at execution, and non-stocked skipping.
  - New `commitment-eligibility.postgres.test.ts` (22 tests, real DB):
    - gate matrix with 15 cases, including a foreign-org SKU
    - D-1 sales: no new sale or receipt after discontinue; a draft can't be confirmed but can be cancelled; the confirmed order fulfils; write-off works
    - D-1 purchasing: an ORDERED PO receives after discontinue; ordering a draft PO is blocked
    - D-2: non-stocked sale and PO with zero balances and movements; a mixed order's cancel releases only the stocked reservation; non-stocked opening gets `NOT_STOCKED`
    - share-lock ordering: confirm waits on an in-flight status change and then refuses
  - **Negative control:** with confirm's share lock removed, the ordering test fails.
- Known limitation, for Phase 15: purchase order detail copy still says receiving increases on-hand, which is not true for non-stocked lines. Lifecycle commands must take `lockSkusForUpdate` for the share lock to serialize with them (Phase 7).
- Verification: tsc clean; vitest 70 files / 631 tests; source lint = 4 pre-existing errors; 26 migrations up to date; drift = pre-existing `Product_name_idx` only; preflight 15/15 = 0. No schema change.

## Phase 3 — Inventory safety / M10 (T3.3, T3.7)

### 3.0 Audit, done before any code change

Every write to `InventoryBalance` and `StockMovement` outside tests:

| Writer | Columns | Lock | Gap |
|---|---|---|---|
| `applyStockChange` (`apply-stock-change.ts`) | `quantityOnHand` (Prisma update of the absolute value from the locked read), plus a movement insert in the same tx | raw upsert `ON CONFLICT DO NOTHING`, then `SELECT … FOR UPDATE OF b` | Never reads `quantityReserved`, so a decrease or `setTo` can leave on-hand below reserved. Only `after < 0` is rejected. |
| `reserveQuantity` (`reserve-stock.ts`) | `quantityReserved` += qty (absolute value from the locked read) | `lockInventoryBalance`: raw upsert, then `FOR UPDATE` | Correct (`available ≥ qty`). |
| `releaseReservedQuantity` (`reserve-stock.ts`) | `quantityReserved` -= qty | same | Correct (`reserved ≥ qty`), but returns `INSUFFICIENT_STOCK`, which is misleading. |
| `prisma/seed.ts` | creates a balance (100/0) and its OPENING movement in one tx | n/a | dev seed only |

- **Callers** (all in a single interactive transaction per command): inventory opening, receive and adjust; order confirm, fulfil and cancel; PO receive (via `receiveStockInTx`); transfer ship, receive and cancel.
- **No other writers:** no other raw SQL touches these tables, and there are no `increment`/`decrement` or `updateMany` calls on balances.
- **Fulfil ordering bug (E4/IC-1):** `fulfillOrder` runs `applyStockChange(SALE, -qty)` first and `releaseReservedQuantity` second. Both statements run under the same row lock in one tx, so no other transaction sees the gap. But the first statement leaves `reserved > onHand` whenever on-hand equals reserved, so a per-statement CHECK (M10) would reject every such fulfil. It also means the invariant holds only by convention, not per statement.
- **Movements:** every physical movement is inserted inside `applyStockChange` in the same tx as the balance update, so the two cannot commit separately. Movement before/after values describe on-hand only.
- **Domain rules found:** on-hand never goes negative (`after < 0` is rejected). Quantities are integers in the app (validated), though the columns are `Decimal(18,4)`. Zero rows (0/0) are normal: they are created by the upsert before validation, or left after stock-out. There is no partial fulfilment; fulfil is all lines at full quantity.
- **Lock order before this phase:** Sku `FOR SHARE` (commitment paths, ids sorted) → InventoryBalance `FOR UPDATE`, taken per line in **document line order**. Two multi-line documents over the same SKUs in opposite order can deadlock. Postgres aborts one, so this is an availability problem, not a correctness one.
- **Read-only dev data check (before M10):**
  - 3 balances, 0 with on-hand < 0, 0 with reserved < 0, 0 with reserved > on-hand
  - 0 fractional quantities, 0 balance ≠ Σ movements, 0 reserved ≠ Σ open confirmed lines, 0 movements with `quantityAfter < 0`
  - no existing CHECK constraints on `InventoryBalance`
  - Production was not checked; see the verification command in 3.2.

### 3.1 Implementation

- **Invariant `0 ≤ quantityReserved ≤ quantityOnHand`.** Every write validates against values read under the balance row lock. M10 also enforces it in the database.
- **`reserve-stock.ts`.** This is the canonical primitive module. Its header documents the invariant and the lock order.
  - `lockInventoryBalance(tx, wh, sku, {ensureRow})`: an optional 0/0 upsert, then `FOR UPDATE OF b`. It returns `id`, `organizationId`, on-hand, reserved and available.
  - `reserveQuantity`: rejects a non-positive or fractional qty (`INVALID_QUANTITY`), and rejects available < qty (`INSUFFICIENT_STOCK`).
  - `releaseReservedQuantity`: no upsert. A missing row gives `BALANCE_NOT_FOUND`. It rejects an invalid qty and rejects reserved < qty with the new code `INSUFFICIENT_RESERVED`.
  - **`consumeReservedStock`** (new) is the only path for fulfilment. Under the lock it requires reserved ≥ qty and on-hand ≥ qty. It then runs **one** guarded `UPDATE … SET onHand = onHand − q, reserved = reserved − q WHERE id = … AND reserved ≥ q AND onHand ≥ q` and checks the row count is 1. It inserts the movement in the same transaction.
  - `sortLinesForLocking`: sorts lines by skuId for a global lock order.
- **`apply-stock-change.ts`** (increase, decrease, setTo) now uses `lockInventoryBalance` and reads reserved. A final on-hand below reserved is rejected with the new code `INSUFFICIENT_AVAILABLE` (409): "Cancel or fulfil orders first". For `setTo`, the target is checked against the reserved value read under the lock. Write-offs and adjustments get no bypass; reducing a committed quantity means cancelling the order. Increases can't break the invariant.
- **Fulfil** (`order-commands.ts`) now calls `consumeReservedStock` (SALE movement, referenceType/Id = order) instead of decrement-then-release. Semantics are unchanged: all lines at full quantity, no partial fulfilment, and non-stocked lines skipped (Phase 6 D-2). Fulfil still applies no commitment gate (D-1).
- **Document row locks** are in the new `server/inventory/document-lock.ts`. `SELECT … FOR UPDATE` on `SalesOrder`, `PurchaseOrder` or `StockTransfer` is the first statement of every status transition: confirm, fulfil, cancel, PO order, receive and cancel, transfer ship, receive and cancel. Draft edits now lock the document and re-check DRAFT inside the transaction.
  - This closes double fulfil, fulfil vs cancel, confirm vs draft edit, and concurrent PO receipts over-receiving (the remaining quantity was computed from an unlocked read).
- **Lock order**, documented in `reserve-stock.ts`: document row → Sku rows (`FOR SHARE`/`FOR UPDATE`, sorted ids) → InventoryBalance rows in sorted skuId order. Every multi-line loop that touches balances iterates `sortLinesForLocking(lines)`: order confirm, fulfil and cancel; PO receive; transfer ship, receive and cancel. This removes the opposite-line-order deadlock.
- **Movements** are inserted only by `applyStockChange` and `consumeReservedStock`, in the same transaction as the balance update. Reservations write no movement. The balance stays the single source of truth for on-hand; the ledger is its audit trail (Σ delta = on-hand is asserted in tests).

### 3.2 M10 — `20261002100700_m10_inventory_balance_invariant`

- A DO-block pre-check counts rows with on-hand < 0, reserved < 0 or reserved > on-hand and **RAISEs** if any exist. It never repairs.
- It then adds 3 CHECKs: `InventoryBalance_quantityOnHand_nonnegative`, `InventoryBalance_quantityReserved_nonnegative` and `InventoryBalance_reserved_lte_onhand`. There is no Prisma schema change, because Prisma can't express CHECKs; drift is unchanged.
- Rollback: `prisma/rollbacks/20261002100700_m10_inventory_balance_invariant.down.sql`.
- **Dev:** the read-only check was re-run immediately before applying (3 balances, 0 violations). The migration was applied with `prisma migrate deploy`, and the constraints were confirmed in `pg_constraint`.
- **Production, not run.** Before deploying, run read-only and stop if anything is non-zero:

  ```
  psql "$PROD_URL" -v ON_ERROR_STOP=1 -At -F ' | ' -c 'SET default_transaction_read_only = on;' -f prisma/verification/r1_preflight.sql
  -- check: balance_invariant_violation (R2 M10) must be 0
  ```

  Violating rows need a business decision. There is no automatic remediation.
- **Deployment order:** deploy the Phase 3 code **before** M10. Instances still running the old fulfil (decrement then release) would fail a fulfil that consumes all on-hand once the CHECK exists. The failure is safe, because the transaction rolls back, but users would see an error.

### 3.3 Tests

- **Mocked suites:**
  - `apply-stock-change.test.ts`: decrease below reserved gives `INSUFFICIENT_AVAILABLE`, decrease to exactly reserved is allowed, setTo below reserved gives `INSUFFICIENT_AVAILABLE`.
  - `order-commands.test.ts`: the fulfil assertions now check the single consume UPDATE plus the SALE movement, and a short reservation fails with no writes.
  - The purchase order and transfer suites were adjusted for the document-lock `$queryRaw`.
- **Obsolete test, replaced:** "fulfills with SALE then releases reserved" asserted the old two-step sequence, which M10 now forbids. It was replaced by "fulfils by consuming the reservation in one statement with a SALE movement". The D-1 fulfil test now asserts the consume movement instead of an `applyStockChange` call. No assertion was weakened.
- **New `server/inventory/inventory-invariant.postgres.test.ts`** (18 tests, real DB; every test also asserts Σ movement delta = on-hand and 0 ≤ reserved ≤ on-hand):
  1. Reserve within available.
  2. Reserve beyond available is rejected.
  3. Release beyond reserved is rejected.
  4. Invalid quantities (0, −1, 1.5) are rejected.
  5. A decrease below reserved is rejected with no movement.
  6. A decrease to exactly reserved is allowed.
  7. setTo below reserved is rejected; setTo equal to reserved is allowed.
  8. M10 CHECKs reject direct violating writes, including the old two-step decrement at reserved = on-hand.
  9. Fulfil consumes both columns with a correct SALE movement.
  10. Fulfil succeeds when all on-hand is reserved.
  11. A short reservation or a second fulfil fails with no movement or balance change.
  12. A PO receipt raises on-hand only.
  13. Concurrent receipts of one PO: exactly one succeeds, the other gets `OVER_RECEIVE`.
  14. Two concurrent reservations: exactly one wins. 14b: four multi-line orders in opposite line order confirm concurrently with no deadlock.
  15. Reserve + decrease: the decrease blocks on the held reservation, then is refused; a free race lets exactly one succeed.
  16. Fulfil + adjustment both block on a held balance lock, then both apply in series; a racing write-off that would eat into the reservation is refused.
  17. Consume + release: the release blocks, then gets `INSUFFICIENT_RESERVED`; order-level fulfil vs cancel lets exactly one succeed with a consistent balance.
- The suite ran 4 times consecutively with no failures.

### 3.4 Verification

- tsc clean.
- vitest: 71 files / 653 tests pass.
- Source lint: the same 4 pre-existing errors.
- 27 migrations, schema up to date.
- Drift: the pre-existing `Product_name_idx` only.
- Preflight: 15/15 = 0.
- Final invariant query (`reserved < 0 OR onHand < 0 OR reserved > onHand`) = **0**.
- Search for writers: `InventoryBalance` is written only by `lockInventoryBalance` (0/0 insert), `applyStockChange`, `reserveQuantity`, `releaseReservedQuantity` and `consumeReservedStock`, plus the seed (100/0 together with its movement) and the M5 backfill (`organizationId` only). `StockMovement` is created only by `applyStockChange`, `consumeReservedStock` and the seed.

### 3.5 Remaining risks

- The production data check for M10 is still to be run, read-only, before deploy. See the deployment order note in 3.2.
- `reserved` is not re-derived from open order lines. A drift between the reserved value and Σ confirmed lines would be caught only by the consume guard, as `INSUFFICIENT_RESERVED`, never silently.
- Transfers use `applyStockChange` decreases, so shipping now refuses to eat into reserved stock (`INSUFFICIENT_AVAILABLE`). This is intended, but it is a behaviour change for stores that oversold through transfers.

## Phase 7 — Product lifecycle safety and concurrency (T3.8, T3.8b, T3.9)

### 7.0 Audit, done before any code change

**Decisions confirmed with the product owner on 2026-10-02:**
- `draft → archived` stays allowed, per spec §7.2. Open documents still block it, under the normal archive rules.
- The type-change guard (D-3, plan §5.8) is in scope for Phase 7.

**Where `Product.status` is written.** There is exactly one writer: `applyProductLifecycle` (`product-service.ts:440–470`).
- It is a plain `prisma.product.update` with no transaction, no lock and no preconditions. It checks only the transition table (`lifecycle.ts`), against a status read before the write. Two concurrent transitions can both pass the check (lost update).
- Restore does not exist: `archived → []`.
- `createProduct` always creates `draft`. Import (`product-import-service.ts:240`) and onboarding (`first-product.ts:128`) call `applyProductLifecycle("activate")` immediately after creating.
- The seed writes no product status. No raw SQL touches `Product.status`.

**SKU writes.**
- `changeSkuCode` already takes `lockSkusForUpdate` and re-reads the status under the lock (Phase 5).
- The SKU's product relationship is set once, at creation, and is never changed. There is no SKU status column.

**API and actions.**
- `POST /api/catalogue/products/[id]/lifecycle` uses `requireSession`, then `resolveCatalogueContext(need: catalog.write)` (Phase 1, from the store, not the cookie).
- Actions are activate, deactivate, discontinue and archive. There is no restore. The response is `{ status }`, which mixes the product status with the HTTP status name (plan T3.8).
- UI: `lifecycleActions()` in `components/catalogue/product-types.ts` offers the same four actions through `useProductTableState.onLifecycle`. It reads only `error` from the response, and there is no restore button. UI work is Phase 15.

**`updateProduct`.**
- Metadata edits check `isProductMetadataEditable` against an unlocked read.
- **The type is changed with no guard and no lock.** Switching stocked → non-stocked while stock, reservations, confirmed orders or in-transit transfers exist strands them. Switching non-stocked → stocked with confirmed orders makes fulfil try to consume a reservation that was never made.

**Existing tests.**
- `catalogue-domain.test.ts`: table only; asserts draft → archived is allowed and archived → active is not.
- `product-service.test.ts`: "lifecycle activate works" and "invalid transition".
- `first-product.test.ts` mocks `applyProductLifecycle`.
- `commitment-eligibility.postgres.test.ts`: D-1 scenarios set the status directly in the database.
- No archive, restore, precondition or race tests exist.

**Downstream open work per SKU.** Status enums: SO `DRAFT|CONFIRMED|FULFILLED|CANCELLED`; PO `DRAFT|ORDERED|PARTIALLY_RECEIVED|RECEIVED|CANCELLED`; transfer `DRAFT|IN_TRANSIT|COMPLETED|CANCELLED`.

| Domain | Open states (spec §7.4) | Effect on stock |
|---|---|---|
| Sales | `DRAFT`, `CONFIRMED` | confirm reserves; fulfil consumes; cancel releases |
| Purchasing | `DRAFT`, `ORDERED`, `PARTIALLY_RECEIVED` | receive increases on-hand |
| Transfers | `DRAFT`, `IN_TRANSIT` | ship decreases the source (quantity off-ledger while in transit); receive increases the destination; cancel of an in-transit transfer restocks the source |
| Inventory | `InventoryBalance` on-hand / reserved, all org warehouses | opening, receive, adjust |

- There are no domain query contracts for "open documents for a SKU" or "stock totals for a SKU". The only cross-domain queries are the Phase 5 `skuIdsReferencedBy*` usage helpers (any status).
- Document `organizationId` columns are nullable until the Release 2 contract, so org scoping must go through `Store.organizationId`.

**Locking before this phase.**
- Document row `FOR UPDATE` (Phase 3) → Sku `FOR SHARE` on authoritative commitments only: confirm, PO order, transfer ship, opening, manual receive, adjust (Phase 6) → InventoryBalance `FOR UPDATE` in sorted skuId order.
- **Gaps found:**
  1. Draft create/update run the commitment gate outside any transaction, with no lock. A gate read made while the product was active can be followed by discontinue + archive committing before the line insert, which leaves a draft line on an archived product.
  2. Execution paths take no SKU lock: fulfil, cancel of a confirmed order, PO receive, transfer receive, cancel of an in-transit transfer. An archive check reading balances and documents in separate statements could interleave with them; for example, it could read 0 on-hand, then see a PO already RECEIVED.
  3. Lifecycle takes no lock at all, so it doesn't serialize with commitments: confirm reads active while discontinue commits, and both succeed.

**Not touched by lifecycle today.** `setStoreSkuPrice` and the store configuration service do not check product status; that is Phase 8/13 (spec §12.6, §13). Read paths for archived products are Phase 12.

**Phase 3 deployment rule, unchanged:** deploy the Phase 3+ code before the M10 migration.

### 7.1 Implementation

**Lifecycle matrix** (`server/catalogue/lifecycle.ts`):

| From | Allowed targets |
|---|---|
| `draft` | `active`, `archived` |
| `active` | `inactive`, `discontinued` |
| `inactive` | `active`, `discontinued` |
| `discontinued` | `archived` |
| `archived` | `inactive` (restore) |

The API exposes these as actions: activate, deactivate, discontinue, archive and restore. `resolveLifecycleAction(from, action)` returns `null` for any pair not in the table, and the service turns that into 400 `INVALID_TRANSITION`. `assertProductStatusTransition` was removed (it had no remaining callers).

**Service** (`server/catalogue/product-lifecycle-service.ts`, moved out of `product-service.ts`). `applyProductLifecycle` resolves `CatalogueContext(catalog.write)` and runs `transitionProductInTx` in a single transaction, which does the following:
1. Takes `FOR UPDATE` on the product's SKU rows (sorted, `lockSkusForUpdate`), then on the product row itself (org-scoped raw SQL). If the product isn't found it returns 404.
2. Re-reads the status under those locks and resolves the action.
3. On activate or restore, requires a SKU (`SKU_REQUIRED`) with a valid code (`SKU_CODE_INVALID`). No other activation requirements were invented.
4. On archive, loads the SKU's open work while the lock is held (`product-open-work.ts`) and returns 409 `ARCHIVE_BLOCKED` with `details` (blocker keys plus counts) when on-hand > 0, reserved > 0, or any SO is DRAFT/CONFIRMED, any PO is DRAFT/ORDERED/PARTIALLY_RECEIVED, or any transfer is DRAFT/IN_TRANSIT.
5. On restore, the category must be valid:
   - Keeping the current category requires it to be active. The category is read with `FOR SHARE`; if it isn't active the result is 409 `RESTORE_CATEGORY_REQUIRED`.
   - An explicit `categoryId` must be an active category in the same organization (`CATEGORY_NOT_FOUND`/`CATEGORY_ARCHIVED`).
   - `categoryId: null` clears the category explicitly.
   - Categories are never reactivated automatically.
6. Writes the status, and on restore also writes the category.

**Domain query contracts** (owned by each domain, org-scoped through `Store.organizationId`):
- `getSkuStockTotals` in inventory-queries
- `countOpenSalesOrdersForSkus` in order-queries
- `countOpenPurchaseOrdersForSkus` in purchase-order-queries
- `countOpenTransfersForSkus` in transfer-queries, scoped through `fromWarehouse.store`

**Type-change guard** (D-3). `updateProduct` now writes inside a transaction holding Sku `FOR UPDATE`. It re-checks that the product is editable and, if the type changes, applies `typeChangeBlockers`:
- stocked → non-stocked is blocked by stock, reservations, confirmed SOs, ordered or partially received POs, and draft or in-transit transfers.
- non-stocked → stocked is blocked by confirmed SOs and ordered or partially received POs.

A blocked change returns 409 `TYPE_CHANGE_BLOCKED` with `details`.

**Lock gaps closed** (see 7.0):
1. Draft create/update for SO, PO and transfers now runs the commitment gate inside the insert/update transaction with `lock: "share"`. Updates run it after the document lock and the DRAFT re-check. This is an intentional change from the plan's "drafts take no explicit lock": without it, an archived product could end up with a draft line.
2. `loadSkuProductState`, used by all execution paths (fulfil, cancel of a confirmed order, PO receive, transfer receive, cancel of an in-transit transfer), now takes Sku `FOR SHARE`. This happens after the document lock and before the balance locks.
3. Lifecycle and type change hold Sku `FOR UPDATE` for the whole check-and-write.

**Lock order everywhere:** Document `FOR UPDATE` → Sku (sorted; `FOR SHARE` for commitments and execution, `FOR UPDATE` for lifecycle and type change) → Product `FOR UPDATE` (lifecycle only) → Category `FOR SHARE` (restore only) → InventoryBalance `FOR UPDATE` (sorted).

Exclusive Sku holders never lock documents or balances; they only read them. So no wait-for cycle exists. Line inserts take FK `FOR KEY SHARE` on the Sku row, which conflicts with `FOR UPDATE`, so inserts also serialize behind lifecycle. The default isolation level is READ COMMITTED; REPEATABLE READ was rejected because its snapshot would predate the lock wait.

**Committed work completes.** Fulfilling a confirmed SO, receiving an ordered PO and receiving an in-transit transfer all succeed on discontinued products (Phase 6 physical gate). Archive cannot be reached while any of that work is open. There are no automatic side effects: nothing is auto-cancelled, inventory is never touched, PSC rows are never deleted, and nothing is auto-archived.

**API.**
- The body is `{storeId, action, categoryId?}`; `categoryId` is accepted only with `restore`.
- The response is now `{ productStatus }` (plan T3.8). The UI reads only `error`.
- Errors carry an optional `details` object.
- Authorization: OWNER and ADMIN may write; OPERATOR gets 403. A foreign store gets 404 `STORE_NOT_FOUND` (Phase 1 resolver, which doesn't reveal that the store exists).

**Deferred.** The reason field for archive and restore is deferred to Phase 11, together with product history; the UI sends none today. The UI has no restore button, and `lifecycleActions()` is unchanged (Phase 15).

**Schema.** No changes and no migration.

**Formatting churn.** Prettier re-wrapped some unrelated lines in `order-commands.ts`, `purchase-order-commands.ts` and `transfer-commands.ts`. The changes are whitespace only.

### 7.2 Tests

**New tests**
- `product-open-work.test.ts`: archive and type-change blocker rules, and the blocker descriptions.
- `catalogue-domain.test.ts`: the full 5×5 matrix, per-action source states, and archived → inactive only.
- `product-lifecycle.postgres.test.ts` (38 tests, real Postgres):
  - Matrix: all 25 status × action pairs.
  - Activation and restore preconditions.
  - Scenarios A–D, with D covering SO, PO, transfers and stock-in for inactive, discontinued and archived products.
  - Archive blockers 1–9, plus unblock and draft → archived.
  - Type-change guard.
  - Authorization (OPERATOR, foreign organization).
  - Races 1–7:
    - 1: confirm × discontinue, both orders, plus draft create
    - 2: confirm × archive
    - 3: archive × confirm, PO and opening
    - 4: two lifecycle transitions
    - 5: discontinue × fulfil
    - 6: archive × PO receive
    - 7: archive × transfer receive

  The races are coordinated with held transactions and row locks, not sleeps. The suite passed 3 repeated runs with no flakes.

**Changed tests**
- `product-service.test.ts`: "lifecycle activate works" and "invalid transition" moved to the lifecycle suites, with stronger coverage. Added type-change-blocked and status-re-checked-under-lock tests.
- `order-commands.test.ts`: "create runs no transaction" became "create writes no balance and takes no balance lock", because drafts now insert in a gate transaction. Added a test that a failed gate inserts nothing.
- PO and transfer command tests: the gate expectation now includes `lock: "share"`.
- `first-product.test.ts` and `catalogue-isolation.test.ts`: mock targets updated.

No assertion was weakened.

### 7.3 Verification (dev database, 2026-10-02)
- `tsc --noEmit` is clean.
- ESLint shows the 4 pre-existing errors only (unchanged since Phase 0).
- Vitest: 73 files and 708 tests, all passing, including all Postgres suites.
- `prisma migrate status` reports 27 migrations, up to date. Drift is only the known `DROP INDEX "Product_name_idx"`.
- The R1 preflight reports 15/15 checks at 0. The balance invariant query reports 0 violations.

### 7.4 Remaining risks
- UI: no restore action, and `ARCHIVE_BLOCKED` details are not rendered yet (Phase 15).
- Pricing and PSC writes don't check archived status (Phase 8/13).
- The reason field and audit history are deferred (Phase 11).
- Document `organizationId` is still nullable, so open-work queries scope through the store (Release 2 contract).
- Every stock write now takes a Sku share lock. A long lifecycle transaction (10 s timeout) briefly blocks writes for that SKU only.

**Phase 3 deployment rule, unchanged:** deploy the Phase 3+ code before the M10 migration.
