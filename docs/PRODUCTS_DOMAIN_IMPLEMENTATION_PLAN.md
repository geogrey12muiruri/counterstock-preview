# Products Domain — Implementation Plan (Phase 3)

Status: **Plan — not implemented**
Date: 2026-10-02
Source of truth: `docs/PRODUCTS_DOMAIN_SPECIFICATION.md` (the "Spec") plus the approved decisions D-1 to D-10 below.
Where this plan and the Spec differ, **this plan wins** only where an approved decision changed
the Spec. Each such change is called out as **(supersedes Spec §x)**.

## 0. Conventions

- `§n` refers to sections of this plan; `Spec §n` refers to the specification.
- File references are `path:line` against the working tree on 2026-10-02.
- **[IMPLEMENTATION CONFLICT]** marks repository evidence that contradicts an approved decision
  or the Spec and therefore forces a specific implementation choice.
- Error handling follows the two patterns already in the repo:
  - Domain commands (inventory, orders, purchasing, transfers) throw via `fail(code, message)`
    and convert with `toErr` (e.g. `server/inventory/inventory-commands.ts`).
  - Catalogue services return `{ ok: false, status, error }` (e.g. `server/catalogue/product-service.ts`).
  - This plan adds a machine-readable `code` to the catalogue result union (T0.4). It does not
    introduce a third pattern.
- Permissions: use the existing `Permission` names (`catalog.read`, `catalog.write`,
  `pricing.read`, `pricing.write`, `stock.read`, `stock.write`, `orders.write`,
  `purchasing.read`, `purchasing.write`) from `lib/tenancy/organization-permissions.ts:28–61`,
  and the existing role helpers in `lib/tenancy/organization-roles.ts`. **No new permission
  names are introduced.** One new role helper is proposed for the AI opt-in (T5.5; approval J-4).
- **Deployment constraint.** `npm run build` runs `prisma migrate deploy` before `next build`
  (`package.json` `build` script). Migrations therefore deploy together with the code of the
  same release. Expand/contract migrations (§3) are split across **two releases**.

### Approved decisions (binding)

| ID | Decision | Effect on Spec |
|---|---|---|
| D-1 | Discontinued: no new sales, POs or transfers. Existing commitments complete. Stock may exist and may be adjusted per Inventory rules. | Matches Spec §7–§8 |
| D-2 | Non-stocked products may be purchased. Stockability is not a purchasing prerequisite. Receipts of non-stocked lines create no inventory. | Resolves Spec D-2 |
| D-3 | Stocked → non-stocked only when on-hand = 0, reserved = 0, and no open stock-dependent commitments. History stays immutable. | **Supersedes Spec §11.3** (which forbade the change after any movement) |
| D-4 | Sale confirmation requires a Store × SKU price that exists and is > 0. No zero-priced sales. | Resolves Spec D-4; supersedes `docs/PRICING_PHASE1.md:50`, `docs/ORDERS_PHASE1.md:28–30` |
| D-5 | No operator price override. The server determines the price. | Resolves Spec D-5 |
| D-6 | Inactive and discontinued products are excluded from actionable low/zero/replenishment counts; still visible in informational views. | Resolves Spec D-6 |
| D-7 | Database-level organization constraints wherever practical, including inventory and document lines. Application authorization remains mandatory. | Resolves Spec D-7 |
| D-8 | Import is whole-file atomic by default. Preview is non-mutating. | **Supersedes Spec §15.2 item 7** |
| D-9 | AI mapping requires a deployment capability AND an organization opt-in. Default off. Headers/schema only. Kill switch. | Resolves Spec D-9 |
| D-10 | Restore archived → inactive. The archived category is never reactivated. The operator must select an active category (or none) when the current category is archived. | Resolves Spec D-10 |

---

## 1. Dependency analysis

### 1.1 Evidence that determines ordering

| # | Evidence | Consequence for ordering |
|---|---|---|
| E1 | Cookie-based organization resolution in `updateProduct`, `changeSkuCode`, `applyProductLifecycle`, all category writes, and import preview (`product-service.ts:292, 396, 450`; `category-service.ts:77, 145, 207, 280`; `import-preview-service.ts:30`) | Tenant resolution must come **first**. Every later catalogue change touches these same functions; doing tenancy first avoids rewriting them twice. |
| E2 | Lifecycle, SKU change and import activation all call the same cookie-resolving entry points; import calls `createCategory` and `applyProductLifecycle` as public services (`product-import-service.ts:87–90, 248–253`) | Import atomicity depends on tx-aware internal functions, which depend on the resolver refactor. |
| E3 | Gates read product state with the global client outside transactions (`inventory-commands.ts:145–196`; `order-commands.ts:112–166`; `purchase-order-commands.ts:135–188`; `transfer-commands.ts:141–185`) | The SKU lock helper (T3.2) must exist before archive preconditions (T3.8) and the commitment gate (T3.1) can be race-free. |
| E4 | Fulfilment decrements on-hand **before** releasing the reservation (`order-commands.ts:477–488`) | The `reserved ≤ onHand` database CHECK (M10) cannot ship until the fulfil order of operations is changed (T3.3). |
| E5 | PO receipt calls `receiveStockInTx`, which requires an `OPENING_STOCK` movement (`inventory-commands.ts:314–332`, `assertOpeningExists` 268–298); the purchase pre-check runs the inventory gate, which rejects non-stocked products (`purchase-order-commands.ts:181–187`; `inventory-commands.ts:80–85`) | Non-stocked purchasing (D-2) needs the gate split (T3.1) before Purchasing changes (T3.4). |
| E6 | `SalesOrderLine.unitPrice` is `NOT NULL` (`schema.prisma:616–630`) and always client-supplied (`order-commands.ts:265, 350`; `lib/validations/order.ts:23–27`) | Server-authoritative pricing (D-4/D-5) requires a schema change (M11) before the Sales command change (T4.2). |
| E7 | Raw SQL inserts into `InventoryBalance` (`server/inventory/apply-stock-change.ts:82`, `server/inventory/reserve-stock.ts:34`) and Prisma creates of `StockMovement` (`apply-stock-change.ts:134`), order/PO/transfer lines | Organization columns on operational tables (M5–M8) need every insert site updated in the **expand** release, before the **contract** release adds NOT NULL and FKs. |
| E8 | No history or audit infrastructure exists (no tables; no audit code in `server/`; `audit.read` defined but unused, `organization-permissions.ts:15`) | History is a new, self-contained table. It is wired into commands **after** those commands have stabilized (Phase 6) to avoid double rework. Commands written in Phases 2–5 must expose a single transaction boundary so history can be appended later without restructuring. |
| E9 | Overview attention, inventory lists and Hub each compute stock status separately (`overview-dashboard-query.ts:24–31, 140–218`; `inventory-balance-queries.ts:85–92`; `product-hub-query.ts:20–27`; `lib/inventory/product-inventory-summary.ts:84–90`) | The canonical stock-position query (T7.1) is independent of the lifecycle work. It can run in parallel after Phase 1. |
| E10 | No E2E framework (devDependencies: `vitest` only); Vitest runs `*.test.ts` in node | API tests call route handlers directly with a mocked session. E2E needs a new framework (approval J-6). |
| E11 | `Organization` has no settings fields (`schema.prisma:114–127`); the existing settings page is store-scoped (`app/workspace/settings/page.tsx`) | The AI org opt-in needs a schema field (M13) and a new organization-level setting surface. |

### 1.2 Derived dependency graph

```text
                     T0.* Safety (AI kill switch, edit-panel data loss, CSV/template, error codes, test harness)
                                   │  (independent; ship first)
                                   ▼
                     T1.1 CatalogueContext resolver ──► T1.2 migrate 20 resolution paths ──► T1.3 remove onboarding workaround
                                   │
            ┌──────────────────────┼─────────────────────────────────────────┐
            ▼                      ▼                                         ▼
  T1.4 M1–M2 composite keys   T2.* catalogue invariants                T7.1 canonical stock-position query (+D-6)
            │                 (SKU lock, tracking, type, categories)         │
            ▼                      │                                         │
  T1.5 M3–M4 PSC/price org         ▼                                         │
            │                 T3.2 SKU lock helper                           │
            ▼                      │                                         │
  T1.6 M5–M8 operational org       ▼                                         │
   (expand → contract)        T3.1 commitment gate + physical gate split     │
                                   │                                         │
              ┌────────────────────┼───────────────────┬────────────┐        │
              ▼                    ▼                   ▼            ▼        │
        T3.3 Sales           T3.4 Purchasing     T3.5 Transfers  T3.6 Inventory direct cmds
        (release-before-     (gate at ORDER,     (gate at ship)          │
         decrement,           non-stocked receipt)                       │
         non-stocked)              │                                     │
              │                    │                                     │
              ▼                    ▼                                     ▼
        T3.7 reserved ≤ onHand (service + M10 CHECK)     T3.9 domain query contracts (open docs, stock totals, usage)
                                   │                                     │
                                   └──────────────► T3.8 lifecycle: archive / restore / type change ◄──┘
                                                         │
                         ┌───────────────────────────────┼───────────────────────────────┐
                         ▼                               ▼                               ▼
              T4.1–T4.2 pricing (M11)          T5.1–T5.4 import atomic (M12)     T5.5 AI org opt-in (M13)
                         │                               │                               │
                         └───────────────┬───────────────┴───────────────────────────────┘
                                         ▼
                              T6.* product history (M14)
                                         ▼
                              T7.2 Hub via contracts, T7.3 retire isStockable (M15), T7.4 cleanup (M16)
                                         ▼
                              T8.* UI completion   ──►   T9.* tests, E2E, docs
```

**Deviation from the suggested order.**
- Pricing (Phase 4) depends on the Sales commitment refactor (T3.3), so it follows Phase 3.
- The canonical stock query (T7.1) has no dependency on lifecycle and can run in parallel from
  Phase 2 onward.
- UI changes that keep a feature working ship **with** their backend task (each task lists them).
  Phase 8 holds only UI work that is new UX or spans several tasks.

---

## 2. Prisma schema plan

Columns marked "new" do not exist today. "Org FK" means a composite FK including `organizationId`.

### 2.1 Organization (`schema.prisma:114–127`)

| Item | Current | Target |
|---|---|---|
| Fields | id, name, status, timestamps | + `aiImportMappingEnabled Boolean @default(false)`, + `aiImportMappingUpdatedAt DateTime?`, + `aiImportMappingUpdatedById String?` (FK User, SetNull) |
| Relations | — | + `productHistoryEvents ProductHistoryEvent[]`, + `importMappingProfiles CatalogueImportMappingProfile[]` |
| Data migration | — | none (default false) |
| Rollback | drop columns | — |

### 2.2 Store (`schema.prisma:270–294`)

| Item | Current | Target |
|---|---|---|
| Keys | PK id; `UNIQUE(organizationId, code)` | + `@@unique([id, organizationId])` (composite FK target) |
| Rollback | drop the unique (only after dependent FKs are dropped) | — |

### 2.3 Warehouse (`schema.prisma:312–334`)

| Item | Current | Target |
|---|---|---|
| Fields | id, storeId, … (no org) | + `organizationId String` (NOT NULL after contract) |
| FKs | `storeId → Store(id)` CASCADE | Replace with `(storeId, organizationId) → Store(id, organizationId)` CASCADE |
| Keys | `UNIQUE(storeId, name)` | + `@@unique([id, organizationId])`, + `@@unique([id, storeId])` |
| Data | — | backfill `organizationId` from `Store` |

### 2.4 ProductStoreConfiguration (`schema.prisma:733–750`)

| Item | Current | Target |
|---|---|---|
| Fields | productId, storeId, enabled, salesEnabled, purchasingEnabled, reorderPoint, reorderQuantity | + `organizationId String` |
| FKs | `productId → Product(id)` RESTRICT; `storeId → Store(id)` CASCADE | `(productId, organizationId) → Product(id, organizationId)` RESTRICT; `(storeId, organizationId) → Store(id, organizationId)` CASCADE |
| Keys | `UNIQUE(productId, storeId)` | unchanged; + `@@index([organizationId])` |
| Data | — | backfill from `Product.organizationId`; verify it equals `Store.organizationId` |

### 2.5 StoreSkuSellPrice (`schema.prisma:716–730`)

| Item | Current | Target |
|---|---|---|
| Fields | storeId, skuId, unitPrice | + `organizationId String` |
| FKs | single-column | `(skuId, organizationId) → Sku(id, organizationId)` RESTRICT; `(storeId, organizationId) → Store(id, organizationId)` CASCADE |
| Constraint | — | + CHECK `unitPrice > 0` (D-4). Local DB has 0 rows. |
| Data | — | backfill from Sku |

### 2.6 Sku (`schema.prisma:425–447`)

| Item | Current | Target |
|---|---|---|
| Keys | `UNIQUE(productId)`, `UNIQUE(productId, organizationId)`, `UNIQUE(organizationId, code)`, index `code`, index `organizationId` | + `@@unique([id, organizationId])` (composite FK target). Keep `UNIQUE(productId)` (Phase 1 1:1 rule). Index cleanup in M16. |
| Usage/immutability | — | **No schema change.** Usage is derived by query (§8). No `lockedAt` column, to avoid a second source of truth. |

### 2.7 Product (`schema.prisma:397–422`)

| Item | Current | Target |
|---|---|---|
| `isStockable` | `Boolean @default(true)` | Expand (M8b): CHECK `isStockable = (type = 'stocked')`. Contract (M15): drop the column. |
| `trackingPolicy` | enum none/lot/serial | Unchanged enum. + CHECK `trackingPolicy = 'none'` (M9b). Removed when lot/serial ships. |
| Indexes | DB has `Product_name_idx` not in the schema | M16: drop `Product_name_idx` (covered by `(organizationId, name)`) |

### 2.8 Category (`schema.prisma:375–394`)

| Item | Current | Target |
|---|---|---|
| Constraint | sibling uniqueness in code only | + expression unique index `(organizationId, COALESCE(parentId, ''), lower(btrim(name)))` (M9). Prisma cannot express it; add it as raw SQL in the migration and document it in a schema comment. |

### 2.9 InventoryBalance (`schema.prisma:451–466`)

| Item | Current | Target |
|---|---|---|
| Fields | warehouseId, skuId, quantityOnHand, quantityReserved | + `organizationId String` |
| FKs | single-column | `(warehouseId, organizationId) → Warehouse(id, organizationId)` RESTRICT; `(skuId, organizationId) → Sku(id, organizationId)` RESTRICT |
| Constraints | none | + CHECK `quantityOnHand >= 0`, CHECK `quantityReserved >= 0`, CHECK `quantityReserved <= quantityOnHand` (M10) |

### 2.10 StockMovement (`schema.prisma:509–532`)

| Item | Current | Target |
|---|---|---|
| Fields | … | + `organizationId String` |
| FKs | single-column | composite to Warehouse and Sku, as for InventoryBalance |
| Immutability | no update path in code | unchanged; history is never rewritten (D-3) |

### 2.11 SalesOrder / SalesOrderLine (`schema.prisma:583–630`)

| Item | Current | Target |
|---|---|---|
| SalesOrder fields | storeId, warehouseId, customerId, … | + `organizationId String`; + `@@unique([id, organizationId])` |
| SalesOrder FKs | separate FKs to Store and Warehouse | `(storeId, organizationId) → Store(id, organizationId)`; `(warehouseId, storeId) → Warehouse(id, storeId)` |
| SalesOrderLine fields | orderId, skuId, quantity, `unitPrice Decimal` NOT NULL | + `organizationId`; **`unitPrice Decimal?`** (nullable while DRAFT; M11) |
| SalesOrderLine FKs | `orderId` CASCADE; `skuId` RESTRICT | `(orderId, organizationId) → SalesOrder(id, organizationId)` CASCADE; `(skuId, organizationId) → Sku(id, organizationId)` RESTRICT |
| Constraint | — | CHECK `unitPrice IS NULL OR unitPrice > 0` |

### 2.12 PurchaseOrder / PurchaseOrderLine (`schema.prisma:634–680`)

The same pattern as Sales:
- PO gets `organizationId`, `UNIQUE(id, organizationId)`, and composite FKs to Store and to
  `Warehouse(id, storeId)`.
- The line gets `organizationId` and composite FKs to the PO and the SKU.
- `unitCost` is unchanged.
- `PurchaseReceipt` and `PurchaseReceiptLine` are unchanged; their organization is reached via
  the PO.

### 2.13 StockTransfer / StockTransferLine (`schema.prisma:535–580`)

| Item | Current | Target |
|---|---|---|
| Transfer fields | fromWarehouseId, toWarehouseId (no store, no org) | + `organizationId`, + `storeId` (backfilled from the source warehouse) |
| Transfer FKs | single-column to Warehouse | `(fromWarehouseId, storeId) → Warehouse(id, storeId)`, `(toWarehouseId, storeId) → Warehouse(id, storeId)` (database-enforces same-store, `transfer-commands.ts:101–106`); `(storeId, organizationId) → Store(id, organizationId)`; + `@@unique([id, organizationId])` |
| Line | transferId, skuId | + `organizationId`; composite FKs to the transfer and the SKU |

[IMPLEMENTATION CONFLICT] **IC-7.** `StockTransfer` has no `storeId` (`schema.prisma:535–564`).
Database-enforced same-store and organization integrity requires adding one. Backfill from
`fromWarehouse.storeId`. The verification query must confirm
`fromWarehouse.storeId = toWarehouse.storeId` for every existing row.

### 2.14 CatalogueImportMappingProfile (`schema.prisma:753–765`)

| Item | Current | Target |
|---|---|---|
| Fields | storeId, name, mapping | + `organizationId String`, + `createdById String?`; `storeId` becomes nullable metadata ("created from store"), FK SetNull |
| Keys | `UNIQUE(storeId, name)` | `UNIQUE(organizationId, name)` |
| Data | — | backfill org from Store. Name collisions across stores of one org are renamed `"<name> (<store name>)"`. Local DB has 0 rows. |

### 2.15 ProductHistoryEvent (new)

| Field | Type | Notes |
|---|---|---|
| id | String cuid | PK |
| organizationId | String | composite FK target via Product |
| productId | String | `(productId, organizationId) → Product(id, organizationId)` RESTRICT |
| skuId | String? | `(skuId, organizationId) → Sku(id, organizationId)` RESTRICT, when set |
| storeId | String? | `(storeId, organizationId) → Store(id, organizationId)` SetNull is impossible on a composite with a NOT NULL org, so use **NO ACTION**. Store deletion is already blocked by RESTRICT FKs from documents. |
| eventType | enum `ProductHistoryEventType` | §14 |
| actorUserId | String | FK User RESTRICT |
| occurredAt | DateTime @default(now()) | |
| before | Json? | changed fields only |
| after | Json? | changed fields only |
| reason | String? | required for archive and restore (service-enforced) |
| context | Json | `{ source: "ui" | "import" | "onboarding" | "api", importJobId?, requestId? }` |
| Indexes | | `(organizationId, productId, occurredAt DESC)`, `(organizationId, occurredAt DESC)` |

There is no `updatedAt`. Append-only is enforced in code (no update or delete functions), and
optionally by a trigger (approval J-5).

### 2.16 Enum changes

- New `ProductHistoryEventType` (§14).
- `ProductStatus`, `ProductType`, `TrackingPolicy` and the document status enums are unchanged.

---

## 3. Migration sequence

**Strategy.**
- Small catalogue tables (PSC, price, profiles) and pure additions are done in **one migration
  per release**: add nullable column → backfill → verify → NOT NULL → FKs. The application code
  that writes the new column ships in the same release.
- High-write operational tables use **expand/contract across two releases**, so that old
  instances still running during the deploy never hit a NOT NULL violation:
  - **Expand:** add nullable column, backfill. Application writes it.
  - **Contract:** verify no NULLs, set NOT NULL, add FKs.
- Every migration begins with a verification block that `RAISE EXCEPTION`s on violations
  (`DO $$ … IF EXISTS (…) THEN RAISE EXCEPTION … $$`). It never reassigns data between
  organizations.

| ID | Release | Purpose | Prerequisite | Schema changes | Backfill | Validation query (must return 0 rows) | Failure condition | Dependent app changes |
|---|---|---|---|---|---|---|---|---|
| **M1** | R1 | Composite FK targets | — | `Store UNIQUE(id, organizationId)`; `Sku UNIQUE(id, organizationId)` | none | — (ids already unique) | none expected | none |
| **M2** | R1 | Warehouse organization (expand) | M1 | Warehouse + `organizationId` nullable; `UNIQUE(id, storeId)` | `UPDATE Warehouse w SET organizationId = s.organizationId FROM Store s WHERE s.id = w.storeId` | `SELECT id FROM "Warehouse" WHERE "organizationId" IS NULL` | NULLs after backfill | Warehouse create (`server/inventory/warehouse-service.ts`) writes `organizationId` from the store |
| **M3** | R1 | PSC organization (full) | M1 | PSC + `organizationId`, NOT NULL, composite FKs (§2.4) | from Product | `SELECT c.id FROM PSC c JOIN Product p ON p.id=c.productId JOIN Store s ON s.id=c.storeId WHERE p.organizationId<>s.organizationId` | any mismatch | `store-config-service.ts`, `product-service.ts` `createProduct` (nested PSC create), onboarding `first-product.ts`, seed |
| **M4** | R1 | Price organization (full) + positive | M1 | StoreSkuSellPrice + `organizationId`, composite FKs, CHECK `unitPrice > 0` | from Sku | mismatch join Sku/Store; `SELECT id FROM price WHERE unitPrice <= 0` | any mismatch or non-positive price | `pricing-service.ts` `setStoreSkuPrice` writes org; validation positive (T4.1) |
| **M5** | R1 | Operational org columns (expand) | M2 | + nullable `organizationId` on InventoryBalance, StockMovement, SalesOrder, SalesOrderLine, PurchaseOrder, PurchaseOrderLine, StockTransfer, StockTransferLine; + nullable `StockTransfer.storeId` | from Warehouse/Store/parent document | per table: `organizationId IS NULL`; cross-org joins of `skuId` vs document org; transfer `from.storeId <> to.storeId` | violations | **All insert sites write org** (raw SQL `apply-stock-change.ts:82`, `reserve-stock.ts:34`; `apply-stock-change.ts:134`; order/PO/transfer creates and line replacements; seed; test fixtures) |
| **M6** | R2 | Warehouse org (contract) | M2 + R1 deployed | Warehouse `organizationId` NOT NULL; `(storeId, organizationId) → Store` FK; `UNIQUE(id, organizationId)` | re-run backfill for stragglers | NULL check | NULLs | none |
| **M7** | R2 | Operational org (contract) | M5, M6 | NOT NULL + composite FKs on all M5 tables (§2.9–§2.13); documents `UNIQUE(id, organizationId)`; `(warehouseId, storeId) → Warehouse(id, storeId)` on SO/PO; transfer warehouse FKs via `storeId` | re-run backfill | as M5 | any violation | none (writes already shipped in R1) |
| **M8a** | R1 | `isStockable` normalization | — | none | `UPDATE Product SET isStockable = (type='stocked')` | `SELECT id FROM Product WHERE isStockable <> (type='stocked')` | mismatch after update | T2.3 writes derived value |
| **M8b** | R1 | `isStockable` lock | M8a | CHECK `isStockable = (type = 'stocked')` | — | — | — | — |
| **M9** | R2 | Category sibling uniqueness | — | raw unique index (§2.8) | none (duplicates must be resolved manually) | `SELECT organizationId, parentId, lower(btrim(name)) FROM Category GROUP BY 1,2,3 HAVING count(*)>1` | duplicates → abort; operator renames | T2.4 maps unique violation to 409 |
| **M9b** | R2 | Tracking restricted | — | CHECK `trackingPolicy = 'none'` | none | `SELECT id FROM Product WHERE trackingPolicy <> 'none'` | non-none rows → abort; operator decides (approval J-3) | T2.2 |
| **M10** | R2 | Inventory reservation invariant | **T3.3 deployed** (release-before-decrement) | CHECKs on InventoryBalance (§2.9) | none | `SELECT id FROM InventoryBalance WHERE quantityOnHand<0 OR quantityReserved<0 OR quantityReserved>quantityOnHand` | violations → abort; repair via documented adjustment | T3.7 |
| **M11** | R2 | Draft lines without price | — | `SalesOrderLine.unitPrice` nullable; CHECK `unitPrice IS NULL OR unitPrice > 0` | none | `SELECT l.id FROM SalesOrderLine l JOIN SalesOrder o ON o.id=l.orderId WHERE o.status<>'DRAFT' AND (l.unitPrice IS NULL OR l.unitPrice<=0)` — **report only**; historical zero-price confirmed lines are kept (CHECK is `NOT VALID` for existing rows, see note) | — | T4.2 |
| **M12** | R2 | Mapping profiles → organization | M1 | §2.14 | org from store; rename collisions | `SELECT organizationId, name FROM profile GROUP BY 1,2 HAVING count(*)>1` after rename | collisions remain | T5.4 |
| **M13** | R2 | AI organization opt-in | — | §2.1 columns | none | — | — | T5.5 |
| **M14** | R3 | Product history | M1 | §2.15 table + enum | none (no back-history; the first event per product is written on its next change. Optional synthetic `product.created` events: approval J-7) | — | — | T6.* |
| **M15** | R4 | Drop `isStockable` | All reads removed (T7.3) | drop column and CHECK | — | — | — | T7.3 |
| **M16** | R4 | Index cleanup | — | drop `Product_name_idx`; drop `Sku_code_idx` only if no code-only query exists (verify with `rg "code:" server` and query plans) | — | — | — | none |

**Note on M11.** Historical confirmed or fulfilled lines with `unitPrice = 0` may exist in
production; there are none locally (0 order lines). The CHECK is added as `NOT VALID` and then
validated only if the report query returns zero rows. Otherwise it stays `NOT VALID`, which
enforces the rule for new rows only, and the report is attached to the release notes.
History is not rewritten.

**Rollback.**
- Each full migration (M3, M4, M12, M13, M14) has a down script: drop FKs, then the column.
- The contract migrations (M6, M7) roll back by dropping NOT NULL and the FKs. The expand
  columns remain harmless.
- M10 and M11 roll back by dropping the CHECKs.
- M15 is **irreversible** without a backfill from `type`. The rollback script re-adds the
  column as `type = 'stocked'`.

**Release grouping.**
- R1 = Phases 0–2 plus M1–M5 and M8. Expand only.
- R2 = Phases 3–5 plus M6–M7 and M9–M13.
- R3 = Phase 6 plus M14.
- R4 = Phase 7 plus M15–M16.

---

## 4. Tenant resolution implementation

### 4.1 Existing resolvers

| Resolver | File | Role |
|---|---|---|
| `resolveStoreAccess(actor, storeId)` | `server/tenancy/store-access.ts:37–92` | Authoritative store authorization; returns `organizationId` from the store row. **Keep.** |
| `canInStore(actor, permission, storeId)` | `store-access.ts:154–173` | Permission check per store. **Keep.** |
| `resolveOrganizationContext(userId, hint)` / `requireOrganizationContext(userId)` | `server/tenancy/organization-context.ts:44–185` | Cookie-hint organization resolution. **Keep for navigation only;** remove from catalogue services. |
| `requireCatalogueOrganization(actor, storeId?)` | `server/catalogue/catalogue-access.ts:31–63` | Dual-mode (store or cookie). **Replace.** |
| `requireCatalogueWrite(context)` | `catalogue-access.ts:65–72` | Role check. **Fold into the new resolver.** |
| `assertStoreOwnsCatalogueOrg` | `catalogue-access.ts:142` | Redundant after the new resolver. **Remove** (T7.4). |
| `requireWorkspaceContext()` | `server/tenancy/require-workspace-store.ts:39–103` | Page-level store from `bkg_current_store`. **Keep.** Also re-sync `bkg_current_organization` when it differs from the store's organization (T1.2-j). |

### 4.2 New resolver (T1.1)

File: `server/catalogue/catalogue-context.ts` (new).

```text
resolveCatalogueContext(actor, {
  storeId: string | null,             // required for every workspace call
  explicitOrganizationId?: string,    // only for no-store flows (onboarding before a store exists)
  need: "catalog.read" | "catalog.write",
}) →
  ok: { actorId, organizationId, organizationRole, storeId | null, canWrite }
  | { ok:false, status:401|403|404|409, code, error }
```

Algorithm:
1. If there is no actor → 401 `UNAUTHENTICATED`.
2. If `storeId` is present:
   - `access = resolveStoreAccess(actor, storeId)`; if null → 404 `STORE_NOT_FOUND`
     (do not reveal existence).
   - `organizationId = access.organizationId`.
   - If `explicitOrganizationId` is present and differs → **409 `ORGANIZATION_MISMATCH`**.
3. Else if `explicitOrganizationId` is present:
   - It must match an active membership in an active organization
     (reuse `resolveOrganizationContext(actor.id, explicitOrganizationId)`); otherwise 403.
4. Else → 400 `STORE_REQUIRED`. There is no cookie fallback.
5. Permission:
   - `need = catalog.read` → `organizationRoleCan(role, "catalog.read")`.
   - `need = catalog.write` → `orgRoleCanWriteCatalogue(role)`.
   - Fail → 403 `FORBIDDEN`.
   - Store access was already checked in step 2.
6. The cookie is **never read** by this function.

Mismatch policy for requests that carry the organization cookie: route handlers do not pass
the cookie as `explicitOrganizationId`. The 409 rule therefore applies only when a client
explicitly sends `organizationId`. The onboarding route is the only current case (T1.3). This
matches "the cookie may remain as navigation context".

### 4.3 The 20 resolution paths and required change

| # | Path | Current | Change |
|---|---|---|---|
| 1 | `listProducts` (`product-service.ts:83`) | store | Use `resolveCatalogueContext(need: read)`; adds the explicit `catalog.read` check |
| 2 | `createProduct` with `enableForStoreId` (148, 155) | store | Resolver with `need: write`; remove the duplicate `canInStore` (180) and `assertStoreOwnsCatalogueOrg` (188) |
| 3 | `createProduct` without a store | cookie | Make `storeId` required in the body (`createProductBodySchema`); `enableForStore` becomes a boolean option |
| 4 | `updateProduct` (292) | cookie | Add a required `storeId` (body); resolver `write` |
| 5 | `changeSkuCode` (396) | cookie | Same as #4 |
| 6 | `applyProductLifecycle` (450) | cookie | Same as #4 |
| 7 | `enableProductForStore` (`store-config-service.ts:37`) | store | Resolver; remove the duplicate checks (50, 60) |
| 8 | `updateProductStoreConfiguration` (118) | store | Resolver; remove the duplicate checks (132, 145) |
| 9 | `getProductStoreConfiguration` (198) | store | Resolver `read` (route unused; keep for API completeness or remove in T7.4) |
| 10 | `listCategories` (`category-service.ts:34`) | cookie in practice | `storeId` required; callers `app/workspace/products/page.tsx:19`, `app/workspace/categories/page.tsx:9`, `GET /api/catalogue/categories` pass the workspace store |
| 11 | `createCategory` (77) | cookie | `storeId` required; resolver `write` |
| 12 | `updateCategory` (145) | cookie | Same |
| 13 | `moveCategory` (207) | cookie | Same |
| 14 | `archiveCategory` (280) | cookie | Same |
| 15 | `importProductsFromCsv` (`product-import-service.ts:102`) | store + cookie mixed | `storeId` required; one context for the whole job, passed to the tx-aware internals (T5.1) |
| 16 | `previewCatalogueImport` (`import-preview-service.ts:30`) | cookie | `storeId` required; resolver `write` |
| 17 | `exportProductsCsv` (297) | store | Resolver `read` |
| 18 | `getProductHubDetail` (`product-hub-query.ts:211`) | store | Resolver `read` |
| 19 | Mapping profiles (`mapping-profile-service.ts:38, 66, 115`) | store, no org | Resolver `write`; queries by `organizationId` after M12 |
| 20 | Onboarding `createFirstProductForOnboarding` (`first-product.ts:99–114`) | store + cookie 409 | Resolver with `storeId`. Remove the cookie equality guard once #6 is store-derived (T1.3). Keep 409 only for an explicit org mismatch. |

Additional non-catalogue callers that must pass a store after the change:
- `components/catalogue/useProductTableState.ts`: PATCH product (208–216), SKU (230), lifecycle
  (313) and the store-config calls.
- `components/catalogue/CategoryTable.tsx:131, 161, 190, 220`.
- `components/catalogue/product-import/useProductImportFlow.ts` (preview, commit, profiles).

---

## 5. Product lifecycle implementation (T3.8)

File: `server/catalogue/product-lifecycle-service.ts` (new; replaces `applyProductLifecycle` in
`product-service.ts:432–477`). Keep `server/catalogue/lifecycle.ts` as the pure transition table.

### 5.1 Transition table (update `lifecycle.ts:3–9`)

```text
draft        → active, archived
active       → inactive, discontinued
inactive     → active, discontinued
discontinued → archived
archived     → inactive          (new)
```

Actions (`lib/validations/catalogue.ts:103` enum): activate, deactivate, discontinue, archive,
**restore** (new).

Body: `{ storeId, action, reason?, categoryId? }`.
- `reason` is required for archive and restore (1–500 chars).
- `categoryId` is accepted only for restore (`string | null`).

### 5.2 Algorithm (single transaction)

```text
ctx = resolveCatalogueContext(actor, { storeId, need: "catalog.write" })
prisma.$transaction(async tx => {
  product = SELECT … FROM Product WHERE id=$1 AND organizationId=$ctx.org FOR UPDATE   // lock product
  sku     = SELECT … FROM Sku WHERE productId=$1 FOR UPDATE                            // lock SKU (§5.4)
  assertProductStatusTransition(product.status, target)            → 400 INVALID_TRANSITION
  preconditions(target):
    activate  : sku exists, code valid                             → 400 SKU_REQUIRED
    archive   : archivePreconditions(tx, ctx.org, sku.id)          → 409 ARCHIVE_BLOCKED + details
    restore   : restorePreconditions(tx, product, categoryId)      → 409 RESTORE_CATEGORY_REQUIRED / 400 CATEGORY_INVALID
  UPDATE Product SET status=target [, categoryId=… for restore]
  recordProductHistory(tx, …)                                      // Phase 6; no-op stub before
}, { isolationLevel: "ReadCommitted", timeout: 10_000 })
```

### 5.3 Ownership of checks

| Check | Owner | Contract (T3.9) |
|---|---|---|
| Transition legality, reason, category validity | Catalogue | `lifecycle.ts`, `category-service` |
| On-hand = 0, reserved = 0 across all org warehouses | Inventory | `inventoryQueries.getSkuStockTotals(tx, orgId, skuId) → { onHand, reserved }` |
| Open sales documents (`DRAFT`, `CONFIRMED`) | Sales | `salesQueries.countOpenDocumentsForSku(tx, orgId, skuId)` |
| Open purchase documents (`DRAFT`, `ORDERED`, `PARTIALLY_RECEIVED`) | Purchasing | `purchasingQueries.countOpenDocumentsForSku(tx, orgId, skuId)` |
| Open transfers (`DRAFT`, `IN_TRANSIT`) | Transfers | `transferQueries.countOpenTransfersForSku(tx, orgId, skuId)` |

Status values were verified: `SalesOrderStatus` `schema.prisma:493–498`; `PurchaseOrderStatus`
500–506; `StockTransferStatus` 486–491.

`ARCHIVE_BLOCKED` returns the details
`{ onHand, reserved, openSalesOrders, openPurchaseOrders, openTransfers }`, so the UI can explain
the block.

### 5.4 Locking protocol (race protection)

| Operation | Lock taken (inside its transaction, before reading product state) |
|---|---|
| Lifecycle transition, type change, SKU code change | `SELECT … FROM "Sku" WHERE id = ANY($ids) ORDER BY id FOR UPDATE` |
| Commitment (confirm SO, order PO, ship transfer, opening stock, manual receive, adjust up) | `SELECT … FROM "Sku" WHERE id = ANY($ids) ORDER BY id FOR SHARE` |
| Draft document create/update (inserts lines) | No explicit lock. The line insert's FK check takes `FOR KEY SHARE` on the Sku row, which conflicts with `FOR UPDATE`. |
| Stock balance rows | Existing `lockInventoryBalance` `FOR UPDATE` (`reserve-stock.ts:28–75`). **Always acquired after the Sku locks** (fixed lock order: Sku ascending → InventoryBalance), to avoid deadlocks. |

Effect:
- An archive and a concurrent confirm serialize. Whichever commits first wins, and the second
  re-reads committed state after acquiring its lock.
- A SKU code change and a concurrent first draft-line insert serialize as well (§8).

Helper: `server/catalogue/sku-lock.ts` with `lockSkusForUpdate(tx, ids)` and
`lockSkusForShare(tx, ids)` (raw SQL, sorted ids).

### 5.5 Errors

| Code | HTTP | When |
|---|---|---|
| `INVALID_TRANSITION` | 400 | Not in the table |
| `REASON_REQUIRED` | 400 | archive/restore without a reason |
| `ARCHIVE_BLOCKED` | 409 | Any archive precondition fails (with details) |
| `RESTORE_CATEGORY_REQUIRED` | 409 | Current category archived and no `categoryId` supplied |
| `CATEGORY_INVALID` | 400 | Supplied category not found in org or archived |
| `PRODUCT_NOT_FOUND` | 404 | |
| `FORBIDDEN` / `ORGANIZATION_MISMATCH` | 403 / 409 | Resolver |

### 5.6 Authorization

`catalog.write` (OWNER/ADMIN) on the current store's organization.

### 5.7 History events (Phase 6)

- `product.lifecycle_changed` `{before:{status}, after:{status}, reason}`.
- Restore additionally records `product.restored` with the category before and after.

### 5.8 Type change guard (D-3) — part of `updateProduct` (T3.8b)

Lock the SKU `FOR UPDATE`, then:

| Change | Blocked when (returns 409 `TYPE_CHANGE_BLOCKED` with details) |
|---|---|
| `stocked → non_stocked` | `onHand ≠ 0` OR `reserved ≠ 0` (Inventory contract) OR any **open stock-dependent commitment**: SalesOrder `CONFIRMED` (holds a reservation), PurchaseOrder `ORDERED` / `PARTIALLY_RECEIVED` (receipt would post stock), StockTransfer `DRAFT` / `IN_TRANSIT` (transfers are inherently stock; `IN_TRANSIT` quantity is off-ledger stock) |
| `non_stocked → stocked` | SalesOrder `CONFIRMED` (confirmed without a reservation; fulfil would try to decrement unreserved stock) OR PurchaseOrder `ORDERED` / `PARTIALLY_RECEIVED` (receipts would start posting stock that needs `OPENING_STOCK`) |

**Not blocking:**
- `DRAFT` sales and purchase orders. They are re-evaluated at commitment under the new type.
- Historical movements. These stay immutable (D-3).

---

## 6. Commitment gate versus physical gate

### 6.1 Gate split (T3.1)

**Commitment gate** (catalogue-owned): `server/catalogue/commitment-eligibility.ts`

```text
assertCommitmentAllowed(tx, { organizationId, storeId, skuIds, operation })
  operation ∈ "sale" | "purchase" | "transfer" | "stock_in"
  reads (after lockSkusForShare): Product.status, type, isSellable, isPurchasable, PSC(enabled, salesEnabled, purchasingEnabled)
```

| Operation | Rules (all must hold) | Failure codes |
|---|---|---|
| sale | status = active; isSellable; PSC exists ∧ enabled ∧ salesEnabled | `PRODUCT_STATUS_BLOCKED`, `NOT_SELLABLE`, `STORE_NOT_ENABLED`, `STORE_SALES_DISABLED` |
| purchase | status = active; isPurchasable; PSC exists ∧ enabled ∧ purchasingEnabled. **No stockability requirement (D-2).** | `PRODUCT_STATUS_BLOCKED`, `NOT_PURCHASABLE`, `STORE_NOT_ENABLED`, `STORE_PURCHASING_DISABLED` |
| transfer | status = active; type = stocked; PSC exists ∧ enabled | `PRODUCT_STATUS_BLOCKED`, `NOT_STOCKED`, `STORE_NOT_ENABLED` |
| stock_in (opening, manual receive, adjust up) | status = active; type = stocked; PSC exists ∧ enabled | as transfer |

**Physical gate** (inventory-owned): replaces `assertMutationAllowed`
(`inventory-commands.ts:72–143`) with `assertPhysicalMutationAllowed(ctx)`, which checks:
1. the warehouse is active and belongs to the document's store;
2. the SKU belongs to the store's organization;
3. `type = stocked` for any movement;
4. quantity rules (integer > 0; available stock for decreases; `reserved ≤ onHand`, §7).

It checks no lifecycle and no PSC.

- **Adjust down** keeps "any status except draft". Draft can never have stock, so the check is
  vacuous but retained.
- `assertMutationAllowed` is deleted after all callers migrate. Callers are listed in Spec §8.2
  and verified at `inventory-commands.ts:223, 341, 382, 400`, `order-commands.ts:165`,
  `purchase-order-commands.ts:181, 472` and `transfer-commands.ts:183`.

### 6.2 Command matrix

| Domain | Command (file:lines) | Creates commitment? | Requires active product (commitment gate)? | Existing committed work allowed after product leaves active? | Physical gate |
|---|---|---|---|---|---|
| Sales | `createOrder` (`order-commands.ts:228–276`) | No (draft) | **Yes** (early feedback; `sale`) | — | warehouse active, in store |
| Sales | `updateDraftOrder` (282–360) | No | **Yes** when lines change | — | same |
| Sales | `confirmOrder` (365–426) | **Yes** (reserves stock for stocked lines) | **Yes — authoritative** (`sale`), plus price > 0 (§10) | — | stocked lines: opening exists, available ≥ qty |
| Sales | `fulfillOrder` (431–507) | No (execution) | **No** | **Yes** (D-1) | stocked lines: release reservation **then** decrement (§7); warehouse active |
| Sales | `cancelOrder` (512–569) | No | No | Yes | release reservations |
| Purchasing | `createPurchaseOrder` (`purchase-order-commands.ts:190–241`) | No (draft) | **Yes** (`purchase`) | — | warehouse active, in store |
| Purchasing | `updateDraftPurchaseOrder` (243–319) | No | **Yes** when lines change | — | same |
| Purchasing | `orderPurchaseOrder` (321–356) | **Yes** (DRAFT → ORDERED) | **Yes — authoritative** (`purchase`) — **missing today** | — | warehouse active |
| Purchasing | `receivePurchaseOrder` (380–539) | No (execution) | **No** | **Yes** (D-1) | stocked lines: opening exists → post RECEIPT; **non-stocked lines: record the receipt line, no movement (D-2)**; warehouse active; over-receive |
| Purchasing | `cancelPurchaseOrder` (541–582) | No | No | Yes | none |
| Transfers | `createTransfer` (`transfer-commands.ts:211–265`) | No (draft) | **Yes** (`transfer`, both warehouses' store PSC) | — | both warehouses active, same store |
| Transfers | `updateDraftTransfer` (270–362) | No | **Yes** when lines change | — | same |
| Transfers | `shipTransfer` (367–458) | **Yes** (stock leaves the source) | **Yes — authoritative** (`transfer`) | — | available ≥ qty; TRANSFER_OUT |
| Transfers | `receiveTransfer` (463–540) | No (execution) | **No** | **Yes** | destination active; opening exists at destination; TRANSFER_IN |
| Transfers | `cancelTransfer` (545–615) | No | No | Yes | IN_TRANSIT restock to source (source active) |
| Inventory | `initializeOpeningStock` (`inventory-commands.ts:216–266`) | Yes (direct) | **Yes** (`stock_in`) | — | integer > 0; no prior opening |
| Inventory | `receiveStock` manual (334–368) | Yes (direct) | **Yes** (`stock_in`) | — | opening exists |
| Inventory | `adjustStock` up (370–425) | Yes (direct) | **Yes** (`stock_in`) | — | opening exists |
| Inventory | `adjustStock` down / setTo below | Correction | **No** (any status except draft; no PSC requirement) | — | after ≥ reserved (§7) |
| Inventory | inventory import (`server/inventory/inventory-import-service.ts:343–344`) | Yes | via `receiveStock` / `initializeOpeningStock` | — | same |

**Draft orders after the product leaves active.**
- A draft can no longer be confirmed: the commitment gate fails with `PRODUCT_STATUS_BLOCKED`.
- It can be cancelled.
- It blocks archive (§11).

---

## 7. Inventory safety: `onHand ≥ reserved` (T3.7)

### 7.1 Where the invariant lives

- **Service:** `applyStockChange` (`server/inventory/apply-stock-change.ts:97–128`) already locks
  the balance row. Extend its check from `after < 0` to
  `after < 0 OR after < quantityReserved` → `fail("INSUFFICIENT_AVAILABLE", …)` for any negative
  delta.
- **Database:** CHECK constraints (M10). Postgres CHECKs are evaluated per statement and cannot
  be deferred, so every command must keep each statement valid.

### 7.2 Commands that can violate it today

| Command | Violation path | Fix |
|---|---|---|
| `fulfillOrder` (`order-commands.ts:477–488`) | Decrements on-hand by qty (statement 1), then releases the reservation (statement 2). Between them, `reserved > onHand` whenever on-hand = reserved. | [IMPLEMENTATION CONFLICT] **IC-1.** Reverse the order: `releaseReservedQuantity` first, then `applyStockChange(SALE, -qty)`. Same transaction, same row lock, so no other transaction can interleave. Better: a single `consumeReservedStock(tx, …)` in `reserve-stock.ts` that updates both columns in **one** `UPDATE` and writes the SALE movement. |
| `adjustStock` delta down / setTo (`inventory-commands.ts:370–425`) | Can set on-hand below reserved | New check in `applyStockChange` → `INSUFFICIENT_AVAILABLE` ("Cannot reduce below reserved quantity (N reserved). Cancel or fulfil orders first.") |
| SALE posted outside fulfil | none exist today | covered by the check |
| `shipTransfer` (`transfer-commands.ts:413–423`) | already checks available | keep |
| `reserveQuantity` (`reserve-stock.ts:90–119`) | already checks available | keep |

### 7.3 Corrections and write-offs

- A write-off of reserved stock (e.g. damaged reserved goods) requires first cancelling the
  order or reducing its quantity. This is an explicit consequence of the approved invariant.
  No "force" path is added.
- Discontinued stock (D-1) is written off with adjust down, subject to the same rule.

---

## 8. SKU immutability (T2.1)

### 8.1 Usage query (`server/catalogue/sku-usage.ts`, aggregating domain contracts)

```sql
SELECT EXISTS (SELECT 1 FROM "StockMovement"     WHERE "skuId" = $1)
    OR EXISTS (SELECT 1 FROM "SalesOrderLine"    WHERE "skuId" = $1)
    OR EXISTS (SELECT 1 FROM "PurchaseOrderLine" WHERE "skuId" = $1)
    OR EXISTS (SELECT 1 FROM "StockTransferLine" WHERE "skuId" = $1) AS used;
```

- Any document status counts as use, including DRAFT and CANCELLED.
- Each `EXISTS` is owned by its domain as `isSkuReferenced(tx, skuId)`. The catalogue
  aggregates them.
- Existing indexes cover these lookups: StockMovement has `skuId` indexes; for line tables the
  unique `(orderId, skuId)` does **not** lead with `skuId`. Add `@@index([skuId])` on
  SalesOrderLine, PurchaseOrderLine and StockTransferLine in M5.

### 8.2 Transaction and race protection

```text
tx:
  lockSkusForUpdate(tx, [skuId])           -- FOR UPDATE conflicts with FK KEY SHARE taken by concurrent line/movement inserts
  if product.status ∉ {draft, active} → 400 SKU_CHANGE_STATUS (existing rule, product-service.ts:410–416)
  if used → 409 SKU_CODE_LOCKED
  UPDATE Sku SET code=$new                 -- unique violation → 409 SKU_CODE_TAKEN
  recordProductHistory(sku.code_changed)   -- Phase 6
```

Postgres takes `FOR KEY SHARE` on the referenced Sku row when inserting any referencing row,
because of the FK check. `FOR UPDATE` conflicts with it. So:
- a concurrent first insert either commits before the code change (and the usage query sees
  it), or
- waits until the code change commits.

### 8.3 API and UI

- `PATCH /api/catalogue/products/[id]/sku` returns
  `409 { code: "SKU_CODE_LOCKED", error: "This SKU code is locked because it has been used in stock or documents." }`.
- Product list and edit payloads include `skuLocked: boolean`, computed in bulk by
  `listProducts`: one query per table with `skuId IN (…)`.
- The edit panel renders the SKU field read-only with a lock hint when `skuLocked`.
- Pessimistic UI: no optimistic update.

### 8.4 Tests

- Unused → change OK.
- Each of the four sources (with DRAFT and CANCELLED variants) → 409.
- Price/PSC only → still changeable.
- Concurrent change + line insert (postgres test): no outcome where the code changed after the
  line committed.

---

## 9. Stockability: retiring `isStockable` (T2.3, T7.3)

### 9.1 Reference classification

All references were verified by search.

| Reference | Classification | Action |
|---|---|---|
| `prisma/schema.prisma:407` | migration-only | M8 CHECK, then M15 drop |
| `prisma/migrations/20260909043100_catalogue_phase1/migration.sql:35` | migration-only | untouched (history) |
| `server/inventory/inventory-commands.ts:53, 80, 172, 211` | replace with `type` | The physical gate uses `type === "stocked"`; remove the field from `GateContext` and `loadMutationContext` |
| `server/orders/order-commands.ts:134, 162` | remove | the commitment gate reads `type` |
| `server/purchasing/purchase-order-commands.ts:157, 185` | remove | purchasing no longer checks stockability (D-2) |
| `server/inventory/transfer-commands.ts:161, 180` | replace with `type` | |
| `server/inventory/inventory-import-service.ts:142` | remove (selected, unused) | |
| `server/inventory/inventory-balance-queries.ts:168` | replace with `type` | filter `type: "stocked"` |
| `server/overview/overview-dashboard-query.ts:146` | remove (redundant with `type` at 147) | |
| `server/catalogue/product-service.ts:36, 135, 222, 266, 328–335, 351, 376` | rewrite | Derive `isStockable = type === "stocked"` on write (R1); remove from `ProductListRow` (R4) |
| `server/catalogue/product-hub-query.ts:38, 279` | replace with `type` | |
| `lib/validations/catalogue.ts:41, 57–66, 81, 92` | remove | drop `isStockable` from create/update schemas; derivation happens server-side |
| `components/catalogue/product-types.ts:12` | UI-only, remove | |
| `components/catalogue/ProductHubView.tsx:250` | UI-only, replace with `type` | |
| `app/workspace/orders/page.tsx:43`, `purchasing/page.tsx:45`, `transfers/page.tsx:37` | rewrite | SKU pickers: orders → sellable ∧ active ∧ PSC sales-enabled (stocked **or** non-stocked); purchasing → purchasable ∧ active ∧ PSC purchasing-enabled (any type); transfers → stocked ∧ active ∧ PSC enabled |
| 11 test files (Spec §25) | rewrite | fixtures drop `isStockable` |
| `docs/CATALOGUE_PHASE1.md`, `docs/INVENTORY_PHASE1.md:59` | documentation-only | T9.4 |

### 9.2 Non-stocked flows (D-2 and the Spec's NON_STOCKED ≠ NON_SELLABLE)

| Flow | Behaviour |
|---|---|
| Sale confirm | Commitment gate `sale`. Skip `assertOpeningExists` and `reserveQuantity` for non-stocked lines. Price rule applies. |
| Sale fulfil | Skip the stock change and reservation release for non-stocked lines. The order becomes `FULFILLED` normally. |
| PO order | Commitment gate `purchase` (no stockability). |
| PO receive | Create the `PurchaseReceiptLine`; **skip `receiveStockInTx`** for non-stocked lines; `derivePoStatus` unchanged. |
| Transfer | Blocked (`NOT_STOCKED`). |
| Inventory views | Non-stocked products never appear (filter `type: "stocked"`). |

[IMPLEMENTATION CONFLICT] **IC-2.** Today purchasing runs the inventory "receipt" gate at
create (`purchase-order-commands.ts:181–187`) and receive (468–472), and receive requires
`OPENING_STOCK` (`inventory-commands.ts:321`). D-2 requires removing stockability from purchasing
eligibility and bypassing stock posting for non-stocked lines.

---

## 10. Pricing (T4.1, T4.2)

### 10.1 Current

The client sends `unitPrice` (`lib/validations/order.ts:23–27`), and the server stores it
verbatim (`order-commands.ts:265, 350`). The UI prefills from `/api/pricing`
(`components/orders/OrderWorkspace.tsx:97–123`) and defaults to `"0"` when there is no price.

### 10.2 Target flow

```text
client sends { skuId, quantity }           (unitPrice removed from the schema; zod strips unknown keys)
server create/update draft:
   price = StoreSkuSellPrice(storeId, skuId)
   line.unitPrice = price?.unitPrice ?? NULL           (informational snapshot while DRAFT)
server confirm (inside tx, after lockSkusForShare):
   for each line:
     price = StoreSkuSellPrice(order.storeId, line.skuId)
     if !price or price.unitPrice <= 0 → fail PRICE_REQUIRED (409) { skuCode }
     line.unitPrice = price.unitPrice                   (authoritative snapshot; overwrites draft value)
   reserve stock (stocked lines) …
after confirm: line.unitPrice immutable (updateDraftOrder already rejects non-DRAFT, order-commands.ts:304–306)
```

| Topic | Rule |
|---|---|
| Order creation | No client price. Draft lines snapshot the current price or NULL. |
| Order update | Re-resolves prices for all lines on every line change. |
| Confirmation | Authoritative price per line; `> 0` required (D-4). |
| Historical line price | Immutable after confirm. Store price changes never rewrite lines. |
| Price change between draft and confirm | The confirmed price is the price at confirmation. The UI shows the draft snapshot and a "price will be confirmed at …" note. If the snapshot differs at confirm, the response includes `repricedLines` so the UI can inform the user. |
| Permissions | Confirm requires `orders.write` + `stock.write` (existing, `order-commands.ts:383–384`). Setting prices requires `pricing.write` (existing). No override path (D-5). |
| Pricing validation | `lib/validations/pricing.ts`: `unitPrice > 0` (was ≥ 0). DB CHECK in M4. |
| Archived products | `setStoreSkuPrice` / `clearStoreSkuPrice` reject with 409 `PRODUCT_ARCHIVED` (Spec §13). |
| Future | Manual override: audited capability with permission, reason, old/new price, actor and timestamp. Zero-price sales. Both recorded in P4. |

[IMPLEMENTATION CONFLICT] **IC-3.** `SalesOrderLine.unitPrice` is NOT NULL
(`schema.prisma:616–630`). The Spec allows drafts without a price, so M11 makes it nullable for
DRAFT lines. Consumers that must handle NULL:
- `server/orders/order-queries.ts` (totals)
- `components/orders/OrderDetailView.tsx`
- `components/orders/OrderWorkspace.tsx`
- `server/catalogue/product-hub-query.ts`
- `components/catalogue/ProductHubView.tsx`

The alternative, requiring a price already at draft creation, would avoid the schema change but
contradicts Spec §13 and is **not** chosen.

[IMPLEMENTATION CONFLICT] **IC-4.**
- Pricing validation currently allows `0` (`lib/validations/pricing.ts`). D-4 forbids
  zero-priced sales, so zero prices become invalid at the source. Local DB has 0 price rows.
- `docs/PRICING_PHASE1.md:37–50` and `docs/ORDERS_PHASE1.md:28–30` describe manual prices and
  are superseded.
- Existing tests that use client prices must be rewritten: `server/pricing/order-pricing.integration.test.ts`,
  `server/orders/order-commands.test.ts`, `server/orders/order-lifecycle.integration.test.ts`.

---

## 11. Archive and restore (T3.8)

### 11.1 Archive

Allowed only from `discontinued` or `draft`, per the transition table. Preconditions are
evaluated inside the lifecycle transaction after `lockSkusForUpdate`. Organization-wide means
across every warehouse of every store of the organization.

```text
Inventory.getSkuStockTotals(tx, org, sku)            → SUM(quantityOnHand) = 0 AND SUM(quantityReserved) = 0
Sales.countOpenDocumentsForSku(tx, org, sku)         → SalesOrder.status IN ('DRAFT','CONFIRMED')                  = 0
Purchasing.countOpenDocumentsForSku(tx, org, sku)    → PurchaseOrder.status IN ('DRAFT','ORDERED','PARTIALLY_RECEIVED') = 0
Transfers.countOpenTransfersForSku(tx, org, sku)     → StockTransfer.status IN ('DRAFT','IN_TRANSIT')            = 0
```

If any fails → 409 `ARCHIVE_BLOCKED` with counts. Archived products:
- are hidden from default product lists (an "Archived" filter shows them);
- have their PSC rows retained but read-only;
- have their price writes rejected.

### 11.2 Restore

```text
from = archived only
reason required
if product.categoryId is null → restore to inactive
else category = load(categoryId)
     if category.status = active → restore to inactive (keep category)
     else if body.categoryId === undefined → 409 RESTORE_CATEGORY_REQUIRED { currentCategory }
     else if body.categoryId === null → restore with categoryId = null   (explicit "no category")
     else validate body.categoryId: same org, active → 400 CATEGORY_INVALID otherwise
          restore with categoryId = body.categoryId
never modify Category.status
```

PSC rows and prices are untouched. The restored product is `inactive`, and the operator
activates it separately.

---

## 12. Import redesign (T5.1–T5.4)

### 12.1 Target pipeline

```text
upload → parse (unchanged: spreadsheet.ts, csv.ts)
→ map (heuristic; AI per §13; saved profile)
→ preview      : non-mutating; returns mapping + FULL-FILE validation report (all rows)
→ commit       : re-parse + re-validate the entire file server-side (never trust preview)
                 if any row invalid → 422 { valid:false, errors[] }  — zero mutations
                 else one interactive transaction: categories → products+SKUs+PSC → activation
                 if anything throws → rollback → 422/409 with the failing row — zero mutations
```

### 12.2 Validation, both in preview and pre-commit (`server/catalogue/import-validate.ts`, new)

Per row:
- schema (`createProductBodySchema` reuse);
- SKU format;
- SKU duplicates **within the file**, and against the organization (one `IN` query);
- category resolution: an existing active category in the org (case-insensitive), or "will be
  created" when `createMissingCategories`; otherwise an error;
- enum values (type, tracking = none only, booleans);
- activation feasibility. Activation from draft only needs a valid SKU, which is guaranteed by
  the previous checks.

The file-level row limit (500, `product-import-service.ts:22`) is unchanged.

### 12.3 Transaction scope

| Operation | In the transaction? | Reason |
|---|---|---|
| Category creation | **Yes** | Via the new `createCategoryInTx(tx, ctx, …)` (T5.1). Today `createCategory` opens no transaction and resolves its own context (`category-service.ts:70–135`). |
| Product + SKU + PSC | **Yes** | Via `createProductInTx(tx, ctx, …)`. The current `createProduct` opens its own `$transaction` (`product-service.ts:213–251`); split into a public wrapper and a tx-aware core. |
| SKU code allocation | **Yes** | Moved inside the transaction (fixes the race noted in Spec §10.1). The unique violation aborts the whole file → 409 with the row. |
| Activation | **Yes** | Via `transitionProductInTx(tx, ctx, productId, "activate")`. Draft → active has no cross-domain preconditions, so it is cheap. |
| History events | **Yes** (Phase 6) | `recordProductHistory(tx, …)` with `context.source = "import"` and an `importJobId` (a cuid generated per commit). |
| Mapping profile save | **No** | It is separate configuration, saved by its own request (`POST /api/catalogue/import-profiles`, `useProductImportFlow.ts:275`) **before** commit. It is not a catalogue mutation. D-8 covers catalogue mutations, and a saved profile is valid regardless of the commit outcome. |

[IMPLEMENTATION CONFLICT] **IC-8.** Prisma's interactive transaction default timeout is 5 s. A
500-row file performs about 1,500–2,500 statements.
- Set `{ timeout: 60_000, maxWait: 10_000 }` for the import transaction.
- Batch creates per row (no `createMany`, because the nested SKU/PSC create needs ids).
- Document that the import holds row locks on newly inserted rows only, so it does not block
  operational commands.
- If production latency to the database makes 500 rows exceed 60 s, reduce `MAX_IMPORT_ROWS`
  rather than abandon atomicity (approval J-8).

### 12.4 Result semantics

- Success → `{ committed: true, created: N, activated: M, categoriesCreated: K }`.
- Failure → `{ committed: false, errors: [{ row, field?, message }] }`. Nothing was written.
- The UI shows either "N products imported" or "Nothing was imported — fix N errors" with the
  failed-rows CSV (reusing `downloadFailedRows`, `useProductImportFlow.ts:244–264`).
- The "(left draft: …)" success path (`product-import-service.ts:254–264`) is deleted.

### 12.5 Future explicit mode

A "row-level" mode could be added later as an explicit option (`mode: "atomic" | "per_row"`),
off by default. **Not implemented.**

### 12.6 Mapping profiles (T5.4, M12)

- Organization-scoped: `listMappingProfiles(ctx)` and `upsertMappingProfile(ctx, …)` keyed by
  `(organizationId, name)`.
- The DELETE route is kept and wired into the UI as a "Delete profile" action in the mapping
  step.

### 12.7 Also

Server defaults equal UI defaults:
- The UI sends `activate`, `createMissingCategories` and `enableForStore` explicitly.
- The server keeps `false` as its default for each of them.

---

## 13. AI mapping (T0.1, T5.5)

| Aspect | Specification |
|---|---|
| Deployment flag | `CATALOGUE_AI_MAPPING_ENABLED` env var; must equal `"true"`. Follow the existing pattern in `lib/onboarding/self-serve.ts:17–20`. This is the **kill switch**: unset → AI fully disabled, regardless of keys or org settings. |
| Provider configuration | Unchanged env vars (`OPENROUTER_API_KEY`/`OPENROUTER_MODEL`, `GROQ_API_KEY`/`GROQ_MODEL`; `mapping-ai.ts:91–119`). A provider key alone no longer enables AI. |
| Organization opt-in | `Organization.aiImportMappingEnabled` (M13), default `false`. |
| Effective rule | `enabled = env flag ∧ provider configured ∧ org opt-in ∧ request.useAi === true`. `useAi` defaults to **false** on the server (change `mapping-ai.ts:127` from `!== false` to `=== true`) and in the UI (`useProductImportFlow.ts:50`). |
| Allowed payload | Canonical field names and descriptions; column header strings; header count; and an optional per-header **inferred data type** computed locally (`number`/`text`/`boolean`/`date`/`empty`). This is schema metadata, not values. |
| Prohibited payload | Any cell value or row content. `sampleRows` is removed from `buildPrompt` (`mapping-ai.ts:43–65`) and from the call site (`import-preview-service.ts:46`). The local heuristic may still use sample rows in-process. |
| Header hygiene | Headers are user data too. Send them truncated to 64 chars each, at most 100 headers. Headers are the minimum needed and are allowed by D-9. |
| Audit logging | No payload logging. A structured server log line per AI call: `{ event: "catalogue_ai_mapping", organizationId, provider, model, headerCount, ok, latencyMs }`. No header text. |
| Failure behaviour | Unchanged fallback to the heuristic with a note (`mapping-ai.ts:168–174, 210–216`). AI failure never blocks import. |
| Who can opt in | Organization OWNER only. Proposed helper `orgRoleCanManageDataSharing(role) = role === "OWNER"` in `lib/tenancy/organization-roles.ts` (approval J-4). |
| UI | Organization setting "AI column suggestions": a toggle with a disclosure ("Column header names are sent to {provider}. Row contents are never sent."). It is visible only when the deployment flag and a provider are configured. The import upload step shows the AI toggle only when the org has opted in. The toggle defaults to off per import. |
| Opt-in record | `aiImportMappingUpdatedAt` / `aiImportMappingUpdatedById` (M13) record who and when. |

[IMPLEMENTATION CONFLICT] **IC-6.** There is no organization-level settings surface. The
existing `app/workspace/settings/page.tsx` edits the **store**. Add an "Organization" section to
that page, gated by OWNER, or a new `app/workspace/settings/organization` route. Placement is
UX only, not a business decision; this plan chooses a section on the existing settings page.

---

## 14. Product history (T6.1–T6.3)

**Integration decision.** No audit or event infrastructure exists to reuse (verified: no tables,
no `server/**` audit code). `ProductHistoryEvent` is therefore the first and only domain history
mechanism. It is not a competing system. A future platform audit log (`audit.read`) may consume
the same command outcomes.

### 14.1 Event types (`ProductHistoryEventType`)

| Event | Written by | before/after fields |
|---|---|---|
| `product_created` | createProductInTx | after: name, type, categoryId, isSellable, isPurchasable, skuCode, status |
| `product_updated` | updateProduct | changed among: name, description, categoryId |
| `product_type_changed` | updateProduct | type |
| `product_sellability_changed` | updateProduct | isSellable |
| `product_purchasability_changed` | updateProduct | isPurchasable |
| `product_tracking_changed` | updateProduct (inert while tracking is restricted) | trackingPolicy |
| `product_lifecycle_changed` | lifecycle service | status (+ action) |
| `product_restored` | lifecycle service | status, categoryId |
| `sku_code_changed` | changeSkuCode | code |
| `store_config_created` | enableProductForStore / createProductInTx | enabled, salesEnabled, purchasingEnabled |
| `store_config_changed` | updateProductStoreConfiguration | changed among: enabled, salesEnabled, purchasingEnabled, reorderPoint, reorderQuantity |

### 14.2 Fields

As in §2.15. Rules:
- `actorUserId` is the authenticated actor.
- `occurredAt` is database `now()`.
- `organizationId`, `productId` and `skuId` are always set where applicable.
- `storeId` is set for store-config events.
- `reason` is required for lifecycle archive and restore and optional otherwise.
- `context.source` is set; `context.importJobId` is set for imports.

### 14.3 Writer

`server/catalogue/product-history.ts`:
- `recordProductHistory(tx, event)` is the only write path.
- `listProductHistory(ctx, productId, { page })` requires `catalog.read`.
- No update or delete.

A multi-field update writes one event per event type touched. Example: a name change plus a
type change produces `product_updated` and `product_type_changed`, in the same transaction.

---

## 15. Product Hub read contract (T7.2)

| Displayed field | Source of truth | Current direct query (`product-hub-query.ts`) | Target contract |
|---|---|---|---|
| Name, description, category, type, sellable, purchasable, status | Catalogue / Product | `product.findFirst` (224–233) | catalogue internal (stays) |
| SKU code, `skuLocked` | Catalogue / SKU (+ usage contracts) | same | `getSkuUsage` (§8) |
| Store enabled / sales / purchasing / reorder per store | Catalogue / PSC | `productStoreConfiguration.findMany` (239–248) | catalogue internal (stays) |
| Current sell price | Pricing | `getCurrentStoreSkuPrice` (151; `pricing-service.ts:62–70`, no permission check) | `pricingQueries.getCurrentPrice(ctx, storeId, skuId)` with `pricing.read` |
| On hand / reserved / available per warehouse | Inventory | `inventoryBalance.findMany` (319–330), stored rows only | `inventoryQueries.getSkuStockPositions(ctx, storeId, skuId)` using the canonical rule (§15.1) |
| Movements | Inventory | `stockMovement.count/findMany` (362–374) | `inventoryQueries.listSkuMovements(ctx, storeId, skuId, page)` |
| Last receipt / last cost | Purchasing | `purchaseReceiptLine.findFirst` (175–186) | `purchasingQueries.getSkuPurchaseSignals(ctx, storeId, skuId)` |
| Open PO count / quantity | Purchasing | `purchaseOrder.count` (187–193) | same contract (add open quantity) |
| Sales activity (confirmed/fulfilled counts) | Sales | none today | `salesQueries.getSkuSalesSignals(ctx, storeId, skuId)` (optional, P4 display) |
| History | Catalogue / ProductHistoryEvent | none | `listProductHistory` |

### 15.1 D-6 filtering (canonical stock position, T7.1)

A stock position exists for every active warehouse in the store × SKU where `type = stocked`
and `PSC.enabled`. On-hand is the balance row, or 0 when there is none.

| View | Products included | Actionable status shown? |
|---|---|---|
| Overview attention counts (zero/low) | `status = active` only (**add the filter** to `overview-dashboard-query.ts:140–149`) and positions per the canonical rule (include virtual zeros) | yes |
| Overview inventory table | active only | yes |
| Inventory list (both views) | all statuses except draft and archived | status column shows lifecycle; **low/zero badges only for active** |
| Product Hub, active product | its positions | yes (low/zero badges, reorder hints) |
| Product Hub, inactive/discontinued | its positions | quantities shown; **no low/zero/replenishment badges**; a neutral note: "Not replenished — product is {status}" |
| Product Hub, archived | quantities (all 0 by precondition) | none |

The four duplicated `stockStatus` functions collapse into `lib/inventory/stock-status.ts`
(`onHand <= 0 → zero`, `reorderPoint != null && onHand <= reorderPoint → low`, else `ok`).

The attention links are also fixed. Today they point to filters that the default `products` view
ignores (`OverviewAttentionSection.tsx:55–58`); they will link to
`/workspace/inventory?view=locations&includeZero=1` and `…&lowStock=1`.

---

## 16. Category implementation (T2.4)

| Rule | Implementation |
|---|---|
| Same-organization parent | Already DB-enforced (composite FK). The service also loads the parent via `loadCategoryInOrganization`. |
| Sibling uniqueness, case-insensitive | Keep `isSiblingNameTaken` for friendly 409s. Add the M9 unique index as the authority; map P2002 → 409 `CATEGORY_NAME_TAKEN`. |
| Archived parent: create | Existing block (`category-service.ts:89–95`). |
| **Archived parent: move** | **Bug fix:** in `moveCategory` after loading the parent (`category-service.ts:219–224`), add `if (parent.status === "archived") → 400 CATEGORY_PARENT_ARCHIVED`. Also reject moving an archived category: `if (existing.status === "archived") → 400 CATEGORY_ARCHIVED`. |
| Cycle detection | Keep `wouldCreateCategoryCycle` (`category-tree.ts:13–31`), but read the tree **inside a transaction with `SELECT … FOR UPDATE` on the moved category's row** (and on the organization's category set via an advisory lock keyed by organizationId), so two concurrent moves cannot create a cycle. |
| Archive | Count only **active** children: `_count: { select: { children: { where: { status: "active" } } } }` (`category-service.ts:286–302`). |
| Restore (new) | Action `restore` on `PATCH /api/catalogue/categories/[id]`. Requires: category archived; parent null or active; no active sibling with the same normalized name. Sets `status = active`. Never touches products or children. |
| Delete (new) | `DELETE /api/catalogue/categories/[id]`. Requires: no products ever assigned (`Product.categoryId` count = 0) **and** no children (any status). Otherwise 409 `CATEGORY_IN_USE`. Products are not historized by category, so "ever" equals "currently". |
| Product edit with current archived category | `updateProduct`: accept `categoryId` equal to `existing.categoryId` even when archived. Reject only a **change to** an archived category (fixes Spec §14 conflict, `product-service.ts:313–325`). |
| Transaction boundaries | Create, update, move, restore and delete each run in one transaction with the advisory lock `pg_advisory_xact_lock(hashtext('category:' || organizationId))`. Category writes are rare, so serializing them per organization is acceptable. |

---

## 17. Authorization matrix

"Store access" means `resolveStoreAccess` succeeds: OWNER and ADMIN have every store; OPERATOR
needs a `StoreMember` row. "Org" is derived from the store via the §4 resolver.

| Operation | Route | Permission | Store access | Organization access | Additional rule |
|---|---|---|---|---|---|
| List products | page `/workspace/products`; `GET /api/catalogue/products` | `catalog.read` | required | from store | `showAll` lists the org catalogue |
| Create product | `POST /api/catalogue/products` | `catalog.write` | required | from store | creates the PSC for the store when `enableForStore` |
| Update product | `PATCH /api/catalogue/products/[id]` | `catalog.write` | required (`storeId` in body) | from store; product must belong to it | type change guard (§5.8); archived current category allowed (§16) |
| SKU change | `PATCH /api/catalogue/products/[id]/sku` | `catalog.write` | required | from store | unused SKU only (§8) |
| Activate / deactivate / discontinue | `POST /api/catalogue/products/[id]/lifecycle` | `catalog.write` | required | from store | transition table |
| Archive | same route, `action: archive` | `catalog.write` | required | from store | preconditions (§11.1); reason |
| Restore | same route, `action: restore` | `catalog.write` | required | from store | category rule (§11.2); reason |
| Store config read | `GET /api/catalogue/products/[id]/store-configs` | `catalog.read` | required | from store | |
| Store config write | `POST/PATCH /api/catalogue/products/[id]/store-configs` | `catalog.write` | required | from store | archived product → 409 |
| Category list | `GET /api/catalogue/categories`; page `/workspace/categories` | `catalog.read` | required | from store | |
| Category create/update/move/archive/restore/delete | `POST /api/catalogue/categories`, `PATCH/DELETE /api/catalogue/categories/[id]` | `catalog.write` | required | from store | §16 rules |
| Import preview | `POST /api/catalogue/products/import/preview` | `catalog.write` | required | from store | non-mutating; AI per §13 |
| Import commit | `POST /api/catalogue/products/import` | `catalog.write` | required | from store | whole-file atomic |
| Mapping profiles | `GET/POST /api/catalogue/import-profiles`, `DELETE /[id]` | `catalog.write` | required | from store; profile org must match | |
| Export | `GET /api/catalogue/products/export` | `catalog.read` | required | from store | formula escaping |
| Template | `GET /api/catalogue/products/import` | session only | not required | not required | static content |
| Product Hub | page `/workspace/products/[id]` | `catalog.read` | required | from store | sections additionally: `pricing.read`, `stock.read`, `purchasing.read` (existing, `product-hub-query.ts:139–140, 165, 299–315`) |
| Set/clear price | `PUT/DELETE /api/pricing` | `pricing.write` (existing) | required | from store | price > 0; archived → 409 |
| AI opt-in toggle | `PATCH /api/organizations/current/settings` (new) | OWNER via `orgRoleCanManageDataSharing` (approval J-4) | required (current store) | from store | requires the deployment flag |
| Onboarding first product | `POST /api/onboarding/products/[storeId]` | `catalog.write` | required | from store | 409 on explicit org mismatch |

---

## 18. UI implementation plan

All mutations stay **pessimistic** (await the server, then refresh), matching the current pattern
in `useProductTableState.ts`. The server is authoritative for every rule. The UI only pre-empts
obvious errors.

| UI area | Current | Target | Validation (client) | Server authority | Error state |
|---|---|---|---|---|---|
| `ProductFormPanel.tsx` / `useProductTableState.ts`: reorder | Always sends null; wipes values (`product-types.ts:76–77`; `useProductTableState.ts:276–283`) | Load the PSC reorder values into the draft; send only changed fields (`undefined` when unchanged) | non-negative decimals | `updateProductStoreConfiguration` | field error |
| Same: type switch | `isStockable` not sent; stays false | No `isStockable` at all; server derives it | — | §5.8 guard | 409 `TYPE_CHANGE_BLOCKED` → inline message listing blockers |
| Same: tracking select | lot/serial selectable (`ProductFormPanel.tsx:147–160`) | Hidden; tracking shown as read-only "None" | — | 400 on non-none | — |
| Same: SKU field | Editable in draft/active | Read-only with lock hint when `skuLocked` | format regex | 409 `SKU_CODE_LOCKED` | inline |
| Same: silent skips | "Product saved." even when the PATCH or SKU is skipped (`useProductTableState.ts:194–303`) | Panel disables fields that cannot be edited in the current status, with an explanation; after save, report per-part results; never claim success for skipped parts | — | — | partial-failure banner |
| Same: category select | Archived current category missing from options | Include the current archived category as a disabled-labelled option "(archived)" so re-saving keeps it | — | §16 | — |
| Product table / row menu (`ProductListTable.tsx`, `RowActionsMenu`) | Activate/deactivate/discontinue/archive | Add **Restore** for archived (new "Archived" filter tab); archive and restore open a dialog requiring a reason; restore dialog shows a category picker when required (409 `RESTORE_CATEGORY_REQUIRED`) | reason 1–500 | §11 | `ARCHIVE_BLOCKED` → dialog lists counts (on hand, reserved, open SOs/POs/transfers) with links |
| Import flow (`ProductImportExport.tsx`, `useProductImportFlow.ts`, steps) | Partial success; AI default on | Preview shows the full-file validation summary; Commit is disabled while errors exist; AI toggle hidden unless the org opted in, default off; profile delete action | — | re-validated server-side | "Nothing was imported" + failed-rows CSV |
| `ProductImportResult.tsx` | Lists only `ok:false`; "All rows imported successfully" (20–23, 32–33) | Two states only: committed (counts) or not committed (errors) | — | — | — |
| Order workspace (`components/orders/OrderWorkspace.tsx`) | Editable `unitPrice`, defaults "0" (73, 101, 487–491) | Price column read-only from the server; "No price set" warning per line; Confirm disabled when any line lacks a price, linking to the Product Hub pricing for writers | — | 409 `PRICE_REQUIRED` | inline per line |
| Order detail (`OrderDetailView.tsx`) | Shows the line price | Handles NULL draft price; shows the "repriced at confirmation" notice | — | — | — |
| Order SKU picker (`app/workspace/orders/page.tsx`) | No organization filter, stocked-only (43) | Organization-scoped; sellable ∧ active ∧ PSC sales-enabled; includes non-stocked | — | commitment gate | — |
| Purchasing / Transfers pickers (`purchasing/page.tsx:45`, `transfers/page.tsx:37`) | stocked-only filters | Purchasing: purchasable ∧ active ∧ PSC purchasing-enabled (any type). Transfers: stocked ∧ active ∧ enabled. | — | commitment gate | — |
| Pricing UI (`ProductHubView.tsx:151–179`) | Accepts 0 | `> 0`; disabled for archived | positive | 400/409 | inline |
| Product Hub (`ProductHubView.tsx`) | Stored-row stock, actionable badges for all statuses | Canonical positions; D-6 badges; SKU lock hint; History section; lifecycle actions | — | — | — |
| Category controls (`CategoryTable.tsx`) | Archive blocked by archived children; no restore/delete; move allows an archived parent | Restore and Delete actions; parent picker excludes archived; clear 409 messages | name 1–… | §16 | inline |
| Organization settings (new section in `app/workspace/settings/page.tsx`) | none | "AI column suggestions" toggle with disclosure (OWNER only; hidden without the deployment flag) | — | §13 | toast |

---

## 19. Test matrix

### 19.1 Database (`*.postgres.test.ts`, skipped without a database)

| Test | Asserts |
|---|---|
| Cross-org PSC insert | FK violation (Product of org A, Store of org B) |
| Cross-org price insert | FK violation |
| Cross-org InventoryBalance / StockMovement / lines / documents | FK violation per table (after M7) |
| Transfer with warehouses of different stores | FK violation (after M7) |
| SalesOrder warehouse not in its store | FK violation |
| Category sibling duplicate (case/whitespace) | unique violation (M9) |
| SKU code duplicate in org | unique violation |
| SKU usage detection | each source table, including DRAFT and CANCELLED |
| SKU code change vs concurrent line insert | serialized (two connections) |
| Archive vs concurrent confirm | exactly one succeeds; never archived-with-reservation |
| `reserved > onHand` direct update | CHECK violation (M10) |
| Fulfil when on-hand = reserved | succeeds (release-before-decrement) |
| Price `<= 0` insert | CHECK violation |
| Confirmed line with NULL price | rejected by the service; CHECK for `<= 0` |
| Migration verification queries | each returns 0 on seeded data |

### 19.2 Services (vitest, mocked or postgres)

| Area | Cases |
|---|---|
| Resolver | store → org; missing store → 400; no access → 404; explicit org mismatch → 409; cookie ignored; read vs write by role |
| Lifecycle | 5×5 transitions incl. restore; reason required; archive each blocker; restore with active / archived / null category; no category status change |
| Type change | each blocker for both directions (§5.8); history movements do not block |
| Commitment gate | operation × status × capability × PSC (missing/enabled/sales/purchasing) |
| Physical gate | warehouse, org, type, quantities; no lifecycle effect |
| Sales | non-stocked confirm/fulfil create no movement; price required at confirm; client price ignored; reprice at confirm; fulfil after discontinue OK |
| Purchasing | non-stocked PO receive creates no movement; order gate; receive after deactivate OK |
| Transfers | ship gate; receive after discontinue OK; non-stocked rejected |
| Inventory | adjust down below reserved rejected; write-off allowed when available |
| Pricing | positive only; archived rejected |
| SKU lock | see §8.4 |
| Category | move under archived parent rejected; archive with archived children OK; restore; delete rules; cycle |
| Import | valid file commits all; one invalid row → zero rows (assert counts of Product/Sku/Category/PSC unchanged); unique race → rollback; activation in the same transaction; mapping profile unaffected |
| AI policy | flag off → no fetch; org off → no fetch; `useAi` default false; payload contains no row values (inspect the mocked fetch body against sample cell strings) |
| History | each command writes the expected event(s) in the same transaction; rollback leaves no event |
| Stock positions | virtual zeros; D-6 filters; one shared status function |

### 19.3 API (route handlers invoked directly with a mocked `getSessionUser`)

For every changed route in §17:
- 401 (no session; the template route returns 200 with a session and 401 without);
- 403 (OPERATOR on writes);
- 404 (other org's product, category or store);
- 409 (explicit org mismatch; domain conflicts);
- 400 (validation);
- success shape.

A new helper `test/api-route-harness.ts` builds `NextRequest`s and mocks the session (T0.5).

### 19.4 E2E (requires approval J-6 for a framework)

1. Create a product.
2. Configure the store.
3. Price the SKU.
4. Sell a stocked product (create → confirm → fulfil).
5. Sell a non-stocked product (no stock movement).
6. Purchase a stocked product (order → receive → stock up).
7. Purchase a non-stocked product (receive → no stock).
8. Transfer a stocked product.
9. Deactivate a product → new order blocked.
10. Discontinue a product → new order, PO and transfer blocked.
11. Fulfil an order confirmed before discontinuing.
12. Receive a PO ordered before deactivating.
13. Archive safely (after write-off and cancellations).
14. Reject an unsafe archive (shows counts).
15. Restore an archived product.
16. Reject a restore when the category is archived → select a category → restored as inactive.
17. Change an unused SKU.
18. Reject a used SKU change.
19. Cross-org access (another org's product URL → 404; explicit org mismatch → 409).
20. Import a valid file.
21. Reject an invalid import atomically (product count unchanged).

---

## 20. Documentation reconciliation (T9.4; not modified in this phase)

| File | Conflicting content | Update |
|---|---|---|
| `docs/CATALOGUE_PHASE1.md` | Global catalogue wording; `isStockable`; tracking as a capability (line 42); operator writes; "tighten SKU change later" (12); route list (39) | Point to the Spec; organization-owned catalogue; `type` authoritative; tracking restricted; SKU lock rule; current routes |
| `docs/INVENTORY_PHASE1.md` | Lifecycle matrix (52–60) gates execution and blocks non-stocked everywhere | Replace with the commitment/physical split (§6); `reserved ≤ onHand` invariant; D-6 attention rules |
| `docs/PRICING_PHASE1.md` | "missing price does not block" (50); manual workflow (37–42); zero allowed (validation) | Authoritative price at confirm; `> 0`; no override; archived products read-only |
| `docs/ORDERS_PHASE1.md` | "missing price does not block sale; manual override allowed" (28–30) | Server-determined price; draft snapshot; confirm reprice; non-stocked lines |
| `docs/PURCHASING_PHASE1.md` | Stock-only purchasing assumptions (receipt posts stock) | Non-stocked lines; gate at ORDER |
| `docs/PRODUCT_HUB.md` | Read-only composition via direct reads | Contracts (§15); D-6 display; history section |
| `docs/ARCHITECTURE_STORE_CENTRIC.md` (~262) | "shared catalog, per-store stock" | Add organization integrity (D-7) and a reference to the Spec |
| `docs/PRODUCTS_DOMAIN_SPECIFICATION.md` | §11.3 (superseded by D-3); §15.2 item 7 (superseded by D-8); §23 open list | Mark D-1 to D-10 resolved; amend §11.3 and §15.2 |
| `.env.example` (45–49) | AI keys only | Add `CATALOGUE_AI_MAPPING_ENABLED` with a privacy note |

---

## 21. Implementation phases

| Phase | Goal | Tasks | Release |
|---|---|---|---|
| 0 — Safety / prerequisites | Stop data loss and data egress now; shared plumbing | T0.1–T0.5 | R1 |
| 1 — Tenant and database integrity | One resolver; org constraints (expand) | T1.1–T1.6 | R1 (expand) / R2 (contract) |
| 2 — Catalogue invariants | SKU lock, tracking, type, categories | T2.1–T2.5 | R1–R2 |
| 3 — Lifecycle and cross-domain commitments | Gates, locks, archive/restore, inventory invariant | T3.1–T3.9 | R2 |
| 4 — Pricing and transaction integrity | Authoritative price | T4.1–T4.2 | R2 |
| 5 — Import / security | Atomic import, org profiles, AI opt-in | T5.1–T5.5 | R2 |
| 6 — Product history | Event table and wiring | T6.1–T6.3 | R3 |
| 7 — Hub / read architecture | Canonical stock, contracts, retire `isStockable` | T7.1–T7.4 (T7.1 may start after Phase 1) | R3–R4 |
| 8 — UI | Cross-cutting UX not shipped with backend tasks | T8.1–T8.3 | R2–R4 |
| 9 — Tests and verification | API harness coverage, E2E, docs | T9.1–T9.4 | continuous; gate for each release |

---

## 22. Task cards

Field order follows the requested template. "Files" lists primary files; tests sit beside them.

### Phase 0

**T0.1 — AI mapping kill switch and headers-only payload**
- **Priority:** P0. **Dependencies:** none.
- **Files:** `server/catalogue/mapping-ai.ts`, `server/catalogue/import-preview-service.ts`, `components/catalogue/product-import/useProductImportFlow.ts`, `components/catalogue/product-import/ProductImportUploadStep.tsx`, `.env.example`.
- **Current:**
  - AI is on when any key exists.
  - The server defaults `useAi` to true (`mapping-ai.ts:127`) and the UI defaults it to true (`useProductImportFlow.ts:50`).
  - Five raw rows are sent (`mapping-ai.ts:43–65`; `import-preview-service.ts:46`).
- **Target:**
  - AI runs only when `CATALOGUE_AI_MAPPING_ENABLED === "true"` ∧ a provider is configured ∧ `useAi === true`. The org opt-in is treated as `false` until T5.5, so AI is effectively off.
  - The payload contains headers and inferred types only.
- **Approach:**
  - Add `isCatalogueAiMappingEnabled()` in `lib/catalogue/ai-flag.ts`, following `lib/onboarding/self-serve.ts`.
  - Remove `sampleRows` from `buildPrompt`.
  - Add a local type inference helper.
  - Add the structured log line.
- **DB:** none. **API:** preview response `aiNote` explains when AI is disabled. **UI:** toggle hidden; default off.
- **Tests:** flag off → no fetch; payload contains no sample cell strings; `useAi` default false.
- **Migration:** none. **Risk:** low; users lose AI suggestions until opt-in.
- **Acceptance:** with keys set and the flag unset, no outbound request occurs. With the flag set, the request body contains no cell values.

**T0.2 — Edit-panel data-loss fixes**
- **Priority:** P0. **Dependencies:** none.
- **Files:** `components/catalogue/product-types.ts`, `components/catalogue/useProductTableState.ts`, `components/catalogue/ProductFormPanel.tsx`, `server/catalogue/product-service.ts` (`listProducts` returns PSC reorder values), `server/catalogue/store-config-service.ts`.
- **Current:**
  - Reorder values are wiped on every save.
  - A `non_stocked → stocked` switch leaves `isStockable` false.
  - Skipped parts are still reported as "Product saved."
- **Target:**
  - Reorder values are loaded and sent only when changed.
  - The server derives `isStockable = type === "stocked"` on every write (product-service create and update).
  - The UI reports exactly what was saved and disables fields that cannot be edited.
- **Approach:** add `reorderPoint` and `reorderQuantity` to `ProductListRow`/`ProductRow`; diff the draft against the original; replace `product-service.ts:327–335` with the derivation.
- **DB:** none (M8a normalizes legacy rows in R1). **API:** `ProductListRow` gains fields. **UI:** as described.
- **Tests:** a save without touching reorder keeps the values; a type switch makes the product stockable; skipped parts are reported.
- **Migration:** M8a/M8b in the same release. **Risk:** low.
- **Acceptance:** the three bugs from Spec §12.3/§11.1 are not reproducible.

**T0.3 — CSV export escaping; template session check**
- **Priority:** P0. **Dependencies:** none.
- **Files:** `lib/catalogue/csv.ts` (`toCsv` 50–55), `app/api/catalogue/products/import/route.ts` (102–111).
- **Current:** no formula escaping; the template is public.
- **Target:**
  - Cells beginning with `= + - @`, tab or CR are prefixed with `'`.
  - The export adds a `status` column.
  - The template GET requires a session.
- **DB:** none. **API:** template 401 without a session. **UI:** none.
- **Tests:** escaping cases; template 401 without a session and 200 with one.
- **Migration:** none. **Risk:** low (the importer must strip a leading `'`; add this to the parser).
- **Acceptance:** an exported cell `=SUM(A1)` round-trips as text.

**T0.4 — Catalogue error codes**
- **Priority:** P0. **Dependencies:** none.
- **Files:** `server/catalogue/*.ts` result types; `app/api/catalogue/**/route.ts`.
- **Current:** `{ ok:false, status, error }`.
- **Target:** add `code: string`, from the codes listed in §5.5, §6.1, §8, §10 and §16, and return it in JSON.
- **DB:** none. **API:** additive `code` field. **UI:** messages keyed by code.
- **Tests:** route tests assert codes.
- **Migration:** none. **Risk:** none.
- **Acceptance:** every catalogue error response includes a `code`.

**T0.5 — Test harness**
- **Priority:** P0. **Dependencies:** none.
- **Files:** new `test/api-route-harness.ts` and `test/fixtures/multi-org.ts` (postgres fixtures for two organizations, stores, warehouses, products).
- **Current:** no route tests.
- **Target:** harness used by every T* test.
- **DB:** test database only.
- **Acceptance:** one sample route test (GET products) passes in CI with and without a database (the postgres part skips).

### Phase 1

**T1.1 — CatalogueContext resolver**
- **Priority:** P0. **Dependencies:** T0.4.
- **Files:** new `server/catalogue/catalogue-context.ts`; `server/catalogue/catalogue-access.ts`.
- **Current:** dual-mode `requireCatalogueOrganization` (`catalogue-access.ts:31–63`).
- **Target:** §4.2.
- **Approach:** implement and unit-test it. Keep the old function, delegating with `storeId` required, until T1.2 completes; then delete it.
- **DB:** none. **API:** none directly. **UI:** none.
- **Tests:** resolver matrix (§19.2).
- **Migration:** none. **Risk:** low.
- **Acceptance:** resolver tests pass; no cookie read in the file.

**T1.2 — Migrate the 20 resolution paths**
- **Priority:** P0. **Dependencies:** T1.1.
- **Files:**
  - `server/catalogue/{product-service,store-config-service,category-service,product-import-service,import-preview-service,mapping-profile-service,product-hub-query}.ts`
  - `server/onboarding/first-product.ts`
  - all `app/api/catalogue/**/route.ts`
  - `app/workspace/{products,categories}/page.tsx`, `app/workspace/products/[id]/page.tsx`
  - `components/catalogue/{useProductTableState.ts,CategoryTable.tsx}`, `components/catalogue/product-import/useProductImportFlow.ts`
  - `lib/validations/catalogue.ts` (add `storeId` to bodies)
  - (j) `server/tenancy/require-workspace-store.ts`: re-sync the org cookie when it differs from the store's organization
- **Current:** §4.3.
- **Target:** §4.3 change column.
- **Approach:**
  - Route handlers read `storeId` from the body (mutations) or the query (GET), and pass it.
  - The client hooks receive the `storeId` prop already available on pages (`app/workspace/products/page.tsx` has `store.id`).
- **DB:** none. **API:** `storeId` required on catalogue mutations and on the categories GET (breaking for any external client; none exist in the repo). **UI:** pass `storeId`.
- **Tests:** API matrix per route; regression: a cookie for org A with a store from org B still edits org B's product (no 404), because the store is authoritative.
- **Migration:** none. **Risk:** medium (touches every catalogue route).
- **Acceptance:** `rg "requireOrganizationContext|requireCatalogueOrganization" server/catalogue` returns nothing; all API tests pass.

**T1.3 — Remove the onboarding cookie workaround**
- **Priority:** P1. **Dependencies:** T1.2.
- **Files:** `server/onboarding/first-product.ts:104–114`, `server/onboarding/first-product.test.ts:166–187`, `server/onboarding/first-product.postgres.test.ts:228–242`.
- **Current:** a 409 when the cookie org ≠ the store org.
- **Target:** no cookie check; activation uses the same context.
- **Tests:** update the existing tests to expect success with mismatched cookies.
- **Risk:** low.
- **Acceptance:** onboarding succeeds regardless of the org cookie.

**T1.4 — Composite keys and Warehouse org (expand)**
- **Priority:** P0. **Dependencies:** none (can run with T1.1).
- **Files:** `prisma/schema.prisma`; `server/inventory/warehouse-service.ts` (create writes org); `prisma/seed.ts`.
- **Migration:** M1, M2.
- **Current:** §2.2, §2.3.
- **Target:** keys added; the warehouse org is backfilled and written.
- **Tests:** postgres test: new warehouse has an org.
- **Risk:** low.
- **Acceptance:** M2 validation returns 0; seed works.

**T1.5 — PSC and price organization integrity**
- **Priority:** P0. **Dependencies:** T1.4.
- **Files:** `prisma/schema.prisma`; `server/catalogue/store-config-service.ts`; `server/catalogue/product-service.ts` (nested PSC create); `server/onboarding/first-product.ts`; `server/pricing/pricing-service.ts`; `lib/validations/pricing.ts` (positive); `prisma/seed.ts`; fixtures.
- **Migration:** M3, M4.
- **Current / Target:** §2.4, §2.5.
- **Tests:** cross-org FK violations; price ≤ 0 rejected.
- **Risk:** medium. The CHECK `unitPrice > 0` fails the migration if production has zero prices (approval J-2).
- **Acceptance:** the validation queries return 0 and the FKs exist.

**T1.6 — Operational organization integrity (expand R1, contract R2)**
- **Priority:** P0. **Dependencies:** T1.4.
- **Files:**
  - `prisma/schema.prisma`
  - `server/inventory/apply-stock-change.ts` (raw INSERT 82; movement create 134)
  - `server/inventory/reserve-stock.ts` (raw INSERT 34)
  - `server/orders/order-commands.ts` (order and line creates 258–265, 343–352)
  - `server/purchasing/purchase-order-commands.ts` (creates and line replacement 219, 300–312)
  - `server/inventory/transfer-commands.ts` (creates and lines; set `storeId`)
  - `prisma/seed.ts`; every test fixture that inserts these rows
- **Migration:** M5 (R1), M6 + M7 (R2).
- **Current:** no org columns (§4 of the Spec).
- **Target:** §2.9–§2.13; add `@@index([skuId])` on line tables (needed by §8).
- **Approach:** add an `organizationId` parameter to `applyStockChange` and `lockInventoryBalance`, derived from the warehouse loaded by callers.
- **Tests:** postgres cross-org violations after M7.
- **Risk:** **high** — wide surface; raw SQL is not type-checked (IC-10).
- **Acceptance:** after R1, `organizationId IS NULL` counts stay 0 for new rows during a full E2E run. After M7, all composite FKs exist.

[IMPLEMENTATION CONFLICT] **IC-10.** The raw SQL inserts (`apply-stock-change.ts:82`,
`reserve-stock.ts:34`) will not fail type-checking when the column is added. They must be
updated by hand and covered by a postgres test that asserts a non-null `organizationId` on
lock-created rows.

### Phase 2

**T2.1 — SKU usage and code lock**
- **Priority:** P0. **Dependencies:** T1.2, T0.4 (and the M5 indexes).
- **Files:**
  - new `server/catalogue/sku-usage.ts`, new `server/catalogue/sku-lock.ts`
  - domain contracts: `server/inventory/inventory-queries.ts` (new or existing), `server/orders/order-queries.ts`, `server/purchasing/*-queries.ts`, `server/inventory/transfer-queries.ts`
  - `server/catalogue/product-service.ts` (`changeSkuCode`, `listProducts` gains `skuLocked`)
  - `components/catalogue/*`
- **Current / Target:** §8.
- **Tests:** §8.4.
- **Risk:** medium.
- **Acceptance:** a used SKU cannot change; concurrency test passes.

**T2.2 — Tracking restricted to `none`**
- **Priority:** P1. **Dependencies:** none.
- **Files:** `lib/validations/catalogue.ts` (`trackingPolicySchema` → `z.literal("none")` for input); `lib/catalogue/import-mapping.ts:147–157`; `server/catalogue/product-import-service.ts:209–223`; `components/catalogue/ProductFormPanel.tsx:147–160`; display helpers keep all values.
- **Migration:** M9b (R2).
- **Tests:** API 400 on lot/serial; import row error.
- **Risk:** low (local DB: all `none`).
- **Acceptance:** lot/serial cannot be set by any path.

**T2.3 — `type` authoritative (expand)**
- **Priority:** P1. **Dependencies:** T0.2.
- **Files:** every "replace with type" or "remove" row of §9.1 except the schema.
- **Current:** `isStockable` is read in gates and queries.
- **Target:** no runtime reads of `isStockable`. Writes are derived until M15.
- **Migration:** M8a/M8b (R1).
- **Tests:** existing suites with fixtures updated.
- **Risk:** low.
- **Acceptance:** `rg isStockable server lib components app` shows only the derived write in product-service and the schema.

**T2.4 — Category rules**
- **Priority:** P1. **Dependencies:** T1.2.
- **Files:** `server/catalogue/category-service.ts`, `server/catalogue/category-tree.ts`, `app/api/catalogue/categories/[id]/route.ts` (+ DELETE handler, + restore action), `lib/validations/catalogue.ts`, `components/catalogue/CategoryTable.tsx`.
- **Migration:** M9.
- **Current / Target:** §16.
- **Tests:** §19.2 category rows.
- **Risk:** low.
- **Acceptance:** the move-under-archived bug is fixed; restore and delete work per the rules; the DB unique index exists.

**T2.5 — Product edit with an archived current category; explicit missing-PSC handling**
- **Priority:** P1. **Dependencies:** T1.2.
- **Files:** `server/catalogue/product-service.ts:313–325`; `components/catalogue/ProductFormPanel.tsx`.
- **Target:**
  - §16 product-edit row.
  - Missing-PSC handling moves into the commitment gate in T3.1, which replaces `order-commands.ts:154` and `purchase-order-commands.ts:177`.
- **Tests:** editing a product in an archived category succeeds without changing the category.
- **Risk:** low.

### Phase 3

**T3.1 — Commitment gate and physical gate**
- **Priority:** P1. **Dependencies:** T2.3, T3.2.
- **Files:** new `server/catalogue/commitment-eligibility.ts`; `server/inventory/inventory-commands.ts` (replace `assertMutationAllowed` and `GateContext`; `loadMutationContext` accepts `tx`).
- **Current / Target:** §6.1.
- **Approach:**
  - Both gates take `tx` and read after the lock.
  - The physical gate is a pure function plus a tx loader.
- **Tests:** §19.2 gate rows.
- **Risk:** medium (core path).
- **Acceptance:** `assertMutationAllowed` is removed; all callers use the new gates.

**T3.2 — SKU lock helper**
- **Priority:** P1. **Dependencies:** none.
- **Files:** `server/catalogue/sku-lock.ts`.
- **Target:** §5.4.
- **Tests:** postgres lock-conflict test.
- **Risk:** low (deadlock risk mitigated by the sorted lock order).

**T3.3 — Sales commands**
- **Priority:** P1. **Dependencies:** T3.1.
- **Files:** `server/orders/order-commands.ts`, `server/inventory/reserve-stock.ts` (`consumeReservedStock`).
- **Target:**
  - Gate at create, update and confirm (`sale`); none at fulfil or cancel.
  - Non-stocked lines skip opening, reservation and stock (§9.2).
  - Fulfil uses `consumeReservedStock` (IC-1).
  - Rename the error for not-sellable (was `SKU_NOT_STOCKABLE`, `order-commands.ts:144`) to `NOT_SELLABLE`.
- **Tests:** §19.2 sales rows.
- **Risk:** medium.
- **Acceptance:** fulfilling an order confirmed before discontinuing succeeds; a non-stocked sale creates no movement.

**T3.4 — Purchasing commands**
- **Priority:** P1. **Dependencies:** T3.1.
- **Files:** `server/purchasing/purchase-order-commands.ts`.
- **Target:**
  - Gate at create, update and order (`purchase`; no stockability).
  - Receive uses only the physical gate for stocked lines.
  - Non-stocked lines record a receipt and skip `receiveStockInTx` (IC-2).
- **Tests:** §19.2 purchasing rows.
- **Risk:** medium.

**T3.5 — Transfer commands**
- **Priority:** P1. **Dependencies:** T3.1.
- **Files:** `server/inventory/transfer-commands.ts`.
- **Target:** gate at create, update and ship (`transfer`); physical only at receive and cancel.
- **Risk:** low.

**T3.6 — Inventory direct commands**
- **Priority:** P1. **Dependencies:** T3.1.
- **Files:** `server/inventory/inventory-commands.ts`, `server/inventory/inventory-import-service.ts`.
- **Target:**
  - Opening, manual receive and adjust up use the `stock_in` gate.
  - Adjust down and setTo-below use physical checks only, plus "not draft".
- **Risk:** low.

**T3.7 — `reserved ≤ onHand` invariant**
- **Priority:** P1. **Dependencies:** T3.3.
- **Files:** `server/inventory/apply-stock-change.ts`; migration M10.
- **Target:** §7.
- **Tests:** adjust below reserved rejected; DB CHECK.
- **Risk:** medium. M10 fails if production violates it (approval J-2).
- **Acceptance:** CHECKs in place; the full suite passes.

**T3.8 — Lifecycle service: archive, restore, type change**
- **Priority:** P1. **Dependencies:** T3.2, T3.9, T2.4.
- **Files:** new `server/catalogue/product-lifecycle-service.ts`; `server/catalogue/lifecycle.ts`; `server/catalogue/product-service.ts` (`updateProduct` type guard); `lib/validations/catalogue.ts` (restore, reason, categoryId); `app/api/catalogue/products/[id]/lifecycle/route.ts` (fix the status/HTTP code mix-up at 35–38: return `{ productStatus }` with HTTP 200).
- **Target:** §5, §11.
- **Tests:** §19.2 lifecycle and type rows; archive race (postgres).
- **Risk:** medium.

**T3.9 — Domain query contracts**
- **Priority:** P1. **Dependencies:** T1.6 (expand).
- **Files:**
  - `server/inventory/inventory-queries.ts`: `getSkuStockTotals`, `hasSkuMovements`, `getSkuStockPositions`, `listSkuMovements`
  - `server/orders/order-queries.ts`: `countOpenDocumentsForSku`, `isSkuOnAnySalesLine`, `countConfirmedForSku`
  - `server/purchasing/purchase-order-queries.ts`: `countOpenDocumentsForSku`, `countCommittedForSku`, `isSkuOnAnyPurchaseLine`, `getSkuPurchaseSignals`
  - `server/inventory/transfer-queries.ts`: `countOpenTransfersForSku`, `isSkuOnAnyTransferLine`
  - `server/pricing/pricing-service.ts`: `getCurrentPrice` with permission
- **Target:** §18 of the Spec; all accept `tx` and `organizationId`.
- **Tests:** each contract against fixtures.
- **Risk:** low.

### Phase 4

**T4.1 — Pricing rules**
- **Priority:** P1. **Dependencies:** T1.5.
- **Files:** `lib/validations/pricing.ts`, `server/pricing/pricing-service.ts`, `components/catalogue/ProductHubView.tsx` (price input).
- **Target:** `> 0`; archived → 409 `PRODUCT_ARCHIVED`.
- **Tests:** validation; archived rejection.
- **Risk:** low.

**T4.2 — Server-authoritative order price**
- **Priority:** P1. **Dependencies:** T3.3, M11.
- **Files:** `prisma/schema.prisma` (M11); `lib/validations/order.ts` (remove `unitPrice`); `server/orders/order-commands.ts`; `server/orders/order-queries.ts`; `components/orders/OrderWorkspace.tsx`; `components/orders/OrderDetailView.tsx`; `server/catalogue/product-hub-query.ts`; the tests listed in IC-4.
- **Target:** §10.2.
- **Tests:** client price ignored; missing/zero price at confirm → 409; repricing reported; confirmed lines immutable.
- **Risk:** medium; behaviour change for operators (approval J-1).
- **Acceptance:** no code path writes a client-supplied `unitPrice`.

### Phase 5

**T5.1 — Tx-aware catalogue internals**
- **Priority:** P1. **Dependencies:** T1.2.
- **Files:** `server/catalogue/product-service.ts` (`createProductInTx`, SKU allocation in tx), `server/catalogue/category-service.ts` (`createCategoryInTx`), `server/catalogue/product-lifecycle-service.ts` (`transitionProductInTx`).
- **Target:** public functions become thin wrappers that resolve context, open a transaction and call the core.
- **Tests:** existing service tests unchanged in behaviour.
- **Risk:** low.

**T5.2 — Whole-file validation and atomic commit**
- **Priority:** P1. **Dependencies:** T5.1, T2.2.
- **Files:** new `server/catalogue/import-validate.ts`; `server/catalogue/product-import-service.ts`; `server/catalogue/import-preview-service.ts`; `app/api/catalogue/products/import/route.ts`; `app/api/catalogue/products/import/preview/route.ts`.
- **Target:** §12.1–§12.4.
- **Tests:** §19.2 import rows.
- **Risk:** medium (IC-8 timeouts).
- **Acceptance:** an invalid row produces zero mutations; a valid file commits everything; the preview reports all errors.

**T5.3 — Import UI result semantics**
- **Priority:** P1. **Dependencies:** T5.2.
- **Files:** `components/catalogue/product-import/{ProductImportResult,ProductImportPreviewStep,useProductImportFlow}.tsx|ts`, `components/catalogue/ProductImportExport.tsx`.
- **Target:** §18 import rows.
- **Risk:** low.

**T5.4 — Organization-scoped mapping profiles**
- **Priority:** P2. **Dependencies:** T1.2.
- **Files:** `prisma/schema.prisma` (M12), `server/catalogue/mapping-profile-service.ts`, `app/api/catalogue/import-profiles/**`, `useProductImportFlow.ts` (+ delete action).
- **Target:** §12.6.
- **Risk:** low.

**T5.5 — AI organization opt-in**
- **Priority:** P1. **Dependencies:** T0.1, T1.2.
- **Files:** `prisma/schema.prisma` (M13); new `server/organizations/organization-settings-service.ts`; new `app/api/organizations/current/settings/route.ts`; `lib/tenancy/organization-roles.ts` (`orgRoleCanManageDataSharing`); `app/workspace/settings/page.tsx` + new component; `server/catalogue/mapping-ai.ts` (check the org flag); `import-preview-service.ts` (pass the org).
- **Target:** §13.
- **Tests:** OWNER-only toggle; the effective-rule matrix; recorded actor and time.
- **Risk:** low.

### Phase 6

**T6.1 — History table and writer**
- **Priority:** P2. **Dependencies:** M1, Phases 3–5 merged.
- **Files:** `prisma/schema.prisma` (M14); new `server/catalogue/product-history.ts`.
- **Target:** §14.
- **Tests:** writer and reader; tenant isolation.
- **Risk:** low.

**T6.2 — Wire history into commands**
- **Priority:** P2. **Dependencies:** T6.1.
- **Files:** product-service, product-lifecycle-service, store-config-service, product-import-service, onboarding first-product.
- **Target:** every command in §14.1 writes events in its transaction.
- **Tests:** per command; rollback leaves no event.
- **Risk:** low.

**T6.3 — Hub history section**
- **Priority:** P2. **Dependencies:** T6.1.
- **Files:** `server/catalogue/product-hub-query.ts`, `components/catalogue/ProductHubView.tsx`, new history route or a server-loaded section.
- **Target:** paginated list with actor, time, change and reason.
- **Risk:** low.

### Phase 7

**T7.1 — Canonical stock positions and D-6**
- **Priority:** P2 (can start after Phase 1). **Dependencies:** T2.3.
- **Files:** new `lib/inventory/stock-status.ts`; `server/inventory/inventory-balance-queries.ts`; `server/overview/overview-dashboard-query.ts`; `lib/inventory/product-inventory-summary.ts`; `server/catalogue/product-hub-query.ts`; `components/overview/OverviewAttentionSection.tsx`; `components/catalogue/ProductHubView.tsx`.
- **Target:** §15.1.
- **Tests:** virtual zeros counted; inactive/discontinued excluded from attention; links filter correctly.
- **Risk:** low–medium (visible number changes on Overview).

**T7.2 — Hub reads via contracts**
- **Priority:** P3. **Dependencies:** T3.9, T7.1.
- **Files:** `server/catalogue/product-hub-query.ts`.
- **Target:** §15 table; no direct `inventoryBalance`/`stockMovement`/`purchase*`/`storeSkuSellPrice` access.
- **Acceptance:** `rg "prisma\.(inventoryBalance|stockMovement|purchase|storeSkuSellPrice)" server/catalogue` returns nothing.

**T7.3 — Retire `isStockable` (contract)**
- **Priority:** P3. **Dependencies:** T2.3 deployed for at least one release.
- **Files:** `prisma/schema.prisma` (M15); `server/catalogue/product-service.ts`; types.
- **Risk:** low.

**T7.4 — Cleanup**
- **Priority:** P3. **Dependencies:** T1.2.
- **Files:**
  - Remove: `disableProductForStore` (`store-config-service.ts:102`); `loadSkuInOrganization`, `loadStoreOrganizationId`, `assertWarehouseSkuSameOrganization`, `assertStoreOwnsCatalogueOrg` (`catalogue-access.ts:118, 142, 154, 165`); the `requireCatalogueOrganization` remnants.
  - Keep and test: `GET /api/catalogue/products` and `GET store-configs`, as API surface.
  - Index cleanup: M16.
- **Risk:** low.

### Phase 8

**T8.1 — Lifecycle UX (archive/restore dialogs, Archived filter)**
- **Dependencies:** T3.8.
- **Files:** `components/catalogue/{ProductListTable,ProductTable,useProductTableState,ProductFilters}.tsx|ts`, `ProductHubView.tsx`.
- **Target:** §18 row.

**T8.2 — Order workspace pricing UX and pickers**
- **Dependencies:** T4.2, T3.3, T3.4.
- **Files:** `components/orders/OrderWorkspace.tsx`, `app/workspace/{orders,purchasing,transfers}/page.tsx`.

**T8.3 — Product Hub D-6, SKU lock and history polish**
- **Dependencies:** T7.1, T2.1, T6.3.

### Phase 9

**T9.1 — API route tests for every route in §17.** **Dependencies:** T0.5 plus each feature task.

**T9.2 — Postgres integration and race tests (§19.1).**

**T9.3 — E2E suite (§19.4).** **Dependencies:** approval J-6.

**T9.4 — Documentation reconciliation (§20).** Ships with R2 (behavioural docs) and R4 (final).

---

## 23. Implementation conflicts (summary)

| ID | Conflict | Resolution in this plan |
|---|---|---|
| IC-1 | Fulfil decrements before releasing the reservation (`order-commands.ts:477–488`), which is incompatible with a `reserved ≤ onHand` CHECK | `consumeReservedStock` single-statement update (T3.3) before M10 |
| IC-2 | Purchasing requires stockability and opening stock (`purchase-order-commands.ts:181–187, 468–472`; `inventory-commands.ts:321`), which contradicts D-2 | Commitment gate without stockability; skip stock posting for non-stocked lines (T3.4) |
| IC-3 | `SalesOrderLine.unitPrice` NOT NULL vs draft-without-price (Spec §13) | M11 nullable plus confirm-time snapshot (T4.2) |
| IC-4 | Pricing allows 0; docs allow manual and missing prices, which contradicts D-4/D-5 | Positive validation and CHECK; docs superseded |
| IC-5 | Store deletion cascades to PSC, price and Warehouse | Composite FKs keep CASCADE on the store side; no behaviour change |
| IC-6 | No organization settings surface for the AI opt-in | New org section on the settings page (T5.5) |
| IC-7 | `StockTransfer` has no `storeId` | Add and backfill (M5/M7) |
| IC-8 | Prisma 5 s transaction timeout vs 500-row atomic import | 60 s timeout; reduce the row limit if needed (J-8) |
| IC-9 | Mapping profile save is a separate request | Explicitly outside the import transaction (configuration, not catalogue) |
| IC-10 | Raw SQL inserts bypass type-checking for new columns | Manual update plus a postgres assertion (T1.6) |
| IC-11 | Spec §11.3 forbids stocked → non-stocked after any movement | Superseded by D-3 (§5.8) |
| IC-12 | Spec §15.2 retains per-row import | Superseded by D-8 (§12) |

---

## 24. Final summary

### A. Dependency graph

See §1.2. Critical path:

```text
T0.4 → T1.1 → T1.2 → T2.3 → T3.2 → T3.1 → {T3.3, T3.4, T3.5, T3.6} → T3.9 → T3.8 → T4.2 → T5.1 → T5.2 → T6.1 → T6.2 → T7.2 → T7.3
```

Parallel tracks:
- Database integrity: `T1.4 → T1.5 → T1.6`.
- Read architecture: `T7.1` (after Phase 1).
- Safety: `T0.1`–`T0.3` (immediate).

### B. Migration sequence

| Release | Migrations |
|---|---|
| R1 | M1 composite keys, M2 Warehouse org (expand), M3 PSC org, M4 price org + CHECK > 0, M5 operational org (expand) + line `skuId` indexes, M8a/M8b `isStockable` normalize + CHECK |
| R2 | M6/M7 org contract (NOT NULL + composite FKs, transfer `storeId`), M9 category unique, M9b tracking CHECK, M10 inventory CHECKs (after T3.3), M11 nullable draft price + CHECK, M12 org mapping profiles, M13 AI opt-in |
| R3 | M14 product history |
| R4 | M15 drop `isStockable`, M16 index cleanup |

### C. File-by-file change map

| File | Tasks |
|---|---|
| `prisma/schema.prisma`, `prisma/seed.ts` | T1.4, T1.5, T1.6, T2.2, T2.3, T2.4, T4.2, T5.4, T5.5, T6.1, T7.3, T7.4 |
| `server/catalogue/catalogue-context.ts` (new) | T1.1 |
| `server/catalogue/catalogue-access.ts` | T1.1, T7.4 |
| `server/catalogue/product-service.ts` | T0.2, T1.2, T1.5, T2.1, T2.3, T2.5, T3.8, T5.1, T6.2, T7.3 |
| `server/catalogue/product-lifecycle-service.ts` (new), `lifecycle.ts` | T3.8, T5.1, T6.2 |
| `server/catalogue/commitment-eligibility.ts` (new), `sku-lock.ts` (new), `sku-usage.ts` (new) | T3.1, T3.2, T2.1 |
| `server/catalogue/store-config-service.ts` | T0.2, T1.2, T1.5, T6.2, T7.4 |
| `server/catalogue/category-service.ts`, `category-tree.ts` | T1.2, T2.4, T5.1 |
| `server/catalogue/product-import-service.ts`, `import-preview-service.ts`, `import-validate.ts` (new) | T1.2, T2.2, T5.2, T6.2 |
| `server/catalogue/mapping-ai.ts`, `lib/catalogue/ai-flag.ts` (new) | T0.1, T5.5 |
| `server/catalogue/mapping-profile-service.ts` | T1.2, T5.4 |
| `server/catalogue/product-hub-query.ts` | T1.2, T4.2, T6.3, T7.1, T7.2 |
| `server/catalogue/product-history.ts` (new) | T6.1 |
| `server/inventory/inventory-commands.ts` | T2.3, T3.1, T3.6 |
| `server/inventory/apply-stock-change.ts`, `reserve-stock.ts` | T1.6, T3.3, T3.7 |
| `server/inventory/transfer-commands.ts` | T1.6, T2.3, T3.5 |
| `server/inventory/inventory-balance-queries.ts`, `inventory-import-service.ts`, `inventory-queries.ts` (new), `transfer-queries.ts` (new) | T2.3, T3.6, T3.9, T7.1 |
| `server/orders/order-commands.ts`, `order-queries.ts` | T1.6, T2.3, T3.3, T3.9, T4.2 |
| `server/purchasing/purchase-order-commands.ts`, `purchase-order-queries.ts` | T1.6, T2.3, T3.4, T3.9 |
| `server/pricing/pricing-service.ts` | T1.5, T3.9, T4.1 |
| `server/overview/overview-dashboard-query.ts`, `lib/inventory/product-inventory-summary.ts`, `lib/inventory/stock-status.ts` (new) | T2.3, T7.1 |
| `server/onboarding/first-product.ts` (+ tests) | T1.2, T1.3, T1.5, T6.2 |
| `server/tenancy/require-workspace-store.ts` | T1.2 |
| `server/inventory/warehouse-service.ts` | T1.4 |
| `server/organizations/organization-settings-service.ts` (new), `lib/tenancy/organization-roles.ts` | T5.5 |
| `lib/validations/catalogue.ts`, `order.ts`, `pricing.ts` | T1.2, T2.2, T2.3, T2.4, T3.8, T4.1, T4.2 |
| `lib/catalogue/csv.ts`, `import-mapping.ts` | T0.3, T2.2 |
| `app/api/catalogue/**` | T0.3, T0.4, T1.2, T2.4, T3.8, T5.2, T5.4 |
| `app/api/organizations/current/settings/route.ts` (new) | T5.5 |
| `app/workspace/{products,categories,orders,purchasing,transfers,settings}/…` | T1.2, T8.2, T5.5 |
| `components/catalogue/*` (form, table, filters, hub, import) | T0.1, T0.2, T1.2, T2.1, T2.2, T2.4, T5.3, T5.4, T8.1, T8.3 |
| `components/orders/OrderWorkspace.tsx`, `OrderDetailView.tsx` | T4.2, T8.2 |
| `components/overview/OverviewAttentionSection.tsx` | T7.1 |
| `.env.example`, `docs/*.md` | T0.1, T9.4 |
| `test/api-route-harness.ts`, `test/fixtures/multi-org.ts` (new) | T0.5 |

### D. Cross-domain contract map

| Contract | Owner | Consumers |
|---|---|---|
| `assertCommitmentAllowed(tx, {org, store, skuIds, operation})` | Catalogue | Sales (create/update/confirm), Purchasing (create/update/order), Transfers (create/update/ship), Inventory (opening/receive/adjust up) |
| `lockSkusForShare` / `lockSkusForUpdate` | Catalogue | All commitment commands / lifecycle, type change, SKU change |
| `assertPhysicalMutationAllowed` | Inventory | All stock movements |
| `consumeReservedStock` | Inventory | Sales fulfil |
| `getSkuStockTotals`, `hasSkuMovements`, `getSkuStockPositions`, `listSkuMovements` | Inventory | Lifecycle, type change, SKU usage, Hub, Overview |
| `countOpenDocumentsForSku`, `countConfirmedForSku`, `isSkuOnAnySalesLine` | Sales | Lifecycle, type change, SKU usage |
| `countOpenDocumentsForSku`, `countCommittedForSku`, `isSkuOnAnyPurchaseLine`, `getSkuPurchaseSignals` | Purchasing | Lifecycle, type change, SKU usage, Hub |
| `countOpenTransfersForSku`, `isSkuOnAnyTransferLine` | Transfers | Lifecycle, type change, SKU usage |
| `getCurrentPrice` | Pricing | Sales confirm/draft, Hub |
| `recordProductHistory` | Catalogue | Catalogue commands, import, onboarding |
| `resolveCatalogueContext` | Catalogue (on tenancy) | Every catalogue route and service |

### E. API change map

| Route | Change |
|---|---|
| `POST /api/catalogue/products` | `storeId` required; `code` in errors |
| `PATCH /api/catalogue/products/[id]` | + `storeId`; no `isStockable`; tracking `none` only; type-change 409 |
| `PATCH /api/catalogue/products/[id]/sku` | + `storeId`; 409 `SKU_CODE_LOCKED` |
| `POST /api/catalogue/products/[id]/lifecycle` | + `storeId`, `restore`, `reason`, `categoryId`; 409 `ARCHIVE_BLOCKED` / `RESTORE_CATEGORY_REQUIRED`; response `{ productStatus }` |
| `GET/POST/PATCH /api/catalogue/products/[id]/store-configs` | resolver; archived → 409 |
| `GET /api/catalogue/products` | `catalog.read`; `skuLocked`, reorder fields |
| `POST /api/catalogue/products/import` | `storeId` required; atomic; 422 with all errors; new response shape |
| `GET /api/catalogue/products/import` | session required |
| `POST /api/catalogue/products/import/preview` | `storeId` required; full validation report; AI policy |
| `GET /api/catalogue/products/export` | `catalog.read`; status column; escaping |
| `GET/POST /api/catalogue/import-profiles`, `DELETE /[id]` | org-scoped |
| `GET/POST /api/catalogue/categories` | `storeId` required |
| `PATCH /api/catalogue/categories/[id]` | + `restore`; move rules |
| `DELETE /api/catalogue/categories/[id]` | **new** |
| `PUT/DELETE /api/pricing` | `> 0`; archived → 409 |
| Sales order routes (create/update/confirm) | `unitPrice` removed from input; 409 `PRICE_REQUIRED`; `repricedLines` |
| PO routes (order/receive) | gate at order; non-stocked receipt |
| Transfer routes | gate semantics only (no shape change) |
| `PATCH /api/organizations/current/settings` | **new** (AI opt-in) |
| `POST /api/onboarding/products/[storeId]` | cookie guard removed |

### F. UI change map

See §18. Summary:
- product form (reorder, type, tracking, SKU lock, category, honest save results);
- product list (Restore, Archived filter, reason dialogs, archive blockers);
- import (full validation, atomic result, AI gated, profile delete);
- order workspace (server price, confirm disabled without price, pickers including non-stocked);
- pricing input (> 0, archived read-only);
- Hub (canonical stock, D-6 badges, history);
- categories (restore, delete, parent picker);
- settings (AI opt-in).

### G. Test matrix

See §19. Database (15 cases), services (15 areas), API (every route × 6 outcome classes),
E2E (21 journeys).

### H. Documentation changes

See §20. Nine files: `CATALOGUE_PHASE1`, `INVENTORY_PHASE1`, `PRICING_PHASE1`, `ORDERS_PHASE1`,
`PURCHASING_PHASE1`, `PRODUCT_HUB`, `ARCHITECTURE_STORE_CENTRIC`, the Spec itself, and
`.env.example`.

### I. Risks

| Risk | Mitigation |
|---|---|
| Operational org columns touch every stock and document write; raw SQL is not type-checked | Expand/contract over two releases; postgres assertions; E2E before contract |
| Contract migrations fail on unknown production data (cross-org rows, zero prices, reserved > on-hand, category duplicates, non-none tracking) | Each migration aborts with a verification query; run the queries read-only against production before scheduling (J-2) |
| Locking introduces deadlocks or latency | Fixed lock order (Sku ascending → InventoryBalance); short transactions; postgres concurrency tests |
| Atomic import exceeds the transaction timeout | 60 s timeout; reduce the row limit (J-8) |
| Behavioural changes for operators (no manual price; drafts unconfirmable after deactivation; adjust-down blocked by reservations) | Release notes; UI explanations by error code |
| Overview numbers change (virtual zeros counted, inactive excluded) | Called out in release notes |
| Breaking API change (`storeId` required) | No external clients in the repo; all internal callers updated in the same task |

### J. Items requiring explicit approval

These are implementation approvals, not open business decisions.

| ID | Item |
|---|---|
| J-1 | Ship server-authoritative pricing (T4.2) in the same release as the order UI change, accepting that existing draft orders with manual prices are repriced at confirmation. |
| J-2 | Run the §3 verification queries read-only against **production** before scheduling R1/R2. Decide how violating rows are repaired; the migrations will refuse to run otherwise. |
| J-3 | If production contains products with `trackingPolicy ≠ none`: reset them to `none` (it is unenforced today) or keep M9b unapplied. |
| J-4 | Restrict the AI opt-in to OWNER via the new helper `orgRoleCanManageDataSharing`, rather than OWNER/ADMIN. |
| J-5 | Add a database trigger that blocks UPDATE/DELETE on `ProductHistoryEvent` (defence in depth), or rely on code-only append-only. |
| J-6 | Add an E2E framework (e.g. Playwright) as a devDependency, with CI wiring. None exists today. |
| J-7 | Whether to backfill synthetic `product_created` history events for existing products. |
| J-8 | Allow reducing `MAX_IMPORT_ROWS` below 500 if atomic import exceeds the transaction timeout in production. |
| J-9 | Two-release expand/contract deployment for operational org columns (R1 → R2), instead of a single release with a brief write-failure window. |
