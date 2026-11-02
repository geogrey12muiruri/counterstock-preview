# CounterStock — Data Model and Database Design

| Field | Value |
|-------|-------|
| **Product** | CounterStock |
| **Document identifier** | 03 |
| **Document type** | Internal Engineering — Data Model and Database Design |
| **Status** | Draft — evidence-backed |
| **Date prepared** | 2026-11-02 |
| **Codebase snapshot** | Branch `counterstock/pos-and-ui` @ `c8efb67` |
| **Primary schema** | `prisma/schema.prisma` (891 lines) |
| **Migrations** | 31 dated folders under `prisma/migrations/` (+ `migration_lock.toml`) |

### Relationship to prior documents

- [`01-system-brief.md`](./01-system-brief.md) — product identity and capability boundaries.
- [`02-architecture-overview.md`](./02-architecture-overview.md) — modular monolith, request/authz flows, workflow traces.

This document focuses on **what is persisted**, how entities relate, and which integrity rules are **database-enforced** versus **application-enforced**. It does not repeat full request lifecycles or UI architecture.

---

## 1. Purpose and scope

### Covers

- PostgreSQL + Prisma data model as declared in the repository.
- Entity groups, relationships, cardinalities, constraints, indexes.
- Multi-tenancy / ownership fields.
- Inventory, sales/POS, purchasing persistence.
- Migration and deletion behaviour evident from schema/migrations.
- Gaps where ownership or integrity rely on application code.

### Technology

| Piece | Role |
|-------|------|
| PostgreSQL | Persistent store |
| Prisma ORM (`prisma-client-js`) | Schema, migrations, typed access |
| `DATABASE_URL` / `DIRECT_URL` | App (often pooled) vs migrate (direct) — see schema datasource comments |

### Outside scope

- Live production/preview database contents.
- Performance tuning or capacity planning.
- Implementing M6/M7 or other schema changes.
- Payment-provider, eTIMS, or audit-log product features (none found as dedicated models).

---

## 2. Database design overview

CounterStock persists operational and catalogue state in a **single PostgreSQL database**. The modular monolith (Document 02) reads and writes through Prisma from Next.js Route Handlers, RSC pages, and `server/*` domain modules.

Design themes visible in the schema:

1. **Organization** as the tenant / billing boundary; **Store** as the operational lens.
2. **Org-scoped catalogue** (Category, Product, Sku, ProductBarcode) with composite `(id, organizationId)` uniqueness enabling composite FKs.
3. **Warehouse × Sku inventory balances** plus a **StockMovement** ledger used as historical stock activity (no FK from movement → balance). Domain writers insert movements; see §7 for immutability limits.
4. **SalesOrder** serving both counter orders and POS (channel + payment/receipt/idempotency columns).
5. Progressive **organizationId denormalization** on operational tables (nullable until Release 2 contracts).

There is no separate reporting database, event store, or soft-delete column convention in the inspected schema.

---

## 3. Domain and entity groups

Exact Prisma model names. Investigation areas without models are called out.

| Group | Models | Purpose |
|-------|--------|---------|
| Identity | `User`, `AuthToken`, `UserIdentity`, `OAuthState` | Accounts, hashed auth tokens, Google identity, OAuth CSRF/PKCE state |
| Organization & membership | `Organization`, `OrganizationMember` | Tenant, org roles (OWNER/ADMIN/OPERATOR) |
| Billing | `Subscription` | Plan entitlements; Stripe ids on org subscription (legacy Stripe fields remain on `User`) |
| Stores | `Store`, `StoreMember` | Locations; store assignment (OPERATOR); `StoreMember.memberRole` is legacy / non-authz |
| Catalogue | `Category`, `Product`, `Sku`, `ProductBarcode` | Org catalogue; Phase 1 one Sku per Product (unique `productId`) |
| Store catalogue config / pricing | `ProductStoreConfiguration`, `StoreSkuSellPrice`, `CatalogueImportMappingProfile` | Enablement/reorder hints; current sell price; saved import mappings |
| Inventory | `Warehouse`, `InventoryBalance`, `StockMovement` | Locations, on-hand/reserved, stock-activity ledger |
| Transfers | `StockTransfer`, `StockTransferLine` | Same-store inter-warehouse moves |
| Parties (records) | `Supplier`, `Customer` | Store-scoped master data — **not** login users |
| Sales / POS | `SalesOrder`, `SalesOrderLine` | Counter + POS; tender/receipt/idempotency on order |
| Purchasing | `PurchaseOrder`, `PurchaseOrderLine`, `PurchaseReceipt`, `PurchaseReceiptLine` | PO lifecycle; persistent receive documents |
| Platform abuse controls | `RateLimitBucket` | Fixed-window counters keyed by policy + subject + window (no org/store FK) |
| Notifications | — | **No** dedicated notification model found |
| Audit log | — | **No** `AuditLog` model; `audit.read` permission exists in RBAC only |

---

## 4. Entity and relationship catalogue (significant models)

PKs are `String` cuid unless noted. Decimal money/qty fields use `@db.Decimal(18, 4)`.

### Identity and access

| Model | Purpose | Keys / uniques | Notable fields |
|-------|---------|----------------|----------------|
| `User` | Account | `email` unique | `passwordHash?`, `status` (`UserStatus`), `sessionVersion`, `platformRole?`, legacy `role` / `plan` / Stripe columns |
| `AuthToken` | Verify/reset | `tokenHash` unique | `type`, `expiresAt`, `consumedAt?`; Cascade on User |
| `UserIdentity` | OAuth subject | `@@unique([provider, providerAccountId])` | Does not grant org/store rights |
| `OAuthState` | CSRF/PKCE | `stateHash` unique | No User FK required |
| `Organization` | Tenant | PK | `status` (`OrganizationStatus`) |
| `OrganizationMember` | Authz membership | `@@unique([organizationId, userId])` | `role`, `status`; Cascade both sides |
| `Subscription` | Entitlements | `organizationId` unique; Stripe ids unique | `plan`, `status`; Cascade on Org |
| `Store` | Ops location | `@@unique([id, organizationId])`, `@@unique([organizationId, code])` | Required `organizationId` (Org Restrict); required `createdById` → User |
| `StoreMember` | Store assignment | `@@unique([storeId, userId])` | `memberRole` legacy; Cascade |

### Catalogue and pricing

| Model | Purpose | Keys / uniques | Notable |
|-------|---------|----------------|---------|
| `Category` | Hierarchy | `@@unique([id, organizationId])` | Composite parent `(parentId, organizationId)`; `status` |
| `Product` | Catalogue item | `@@unique([id, organizationId])` | Optional `categoryId`; `quantityMode`, `type`, `status`, `isStockable` (+ DB CHECK vs type); optional `sku` |
| `Sku` | Sell/stock identity | `@@unique([productId])`, `(org, code)`, `(id, org)` | Exactly one row per product **when present** |
| `ProductBarcode` | Alt identifiers | `@@unique([organizationId, value])` | Composite FK to Sku; Cascade with Sku |
| `StoreSkuSellPrice` | Current price | `@@unique([storeId, skuId])` | Composite org FKs; CHECK `unitPrice > 0` |
| `ProductStoreConfiguration` | Enablement | `@@unique([productId, storeId])` | Composite org FKs; reorder decimals optional |
| `CatalogueImportMappingProfile` | Import maps | `@@unique([storeId, name])` | Direct FK to Store only; org ownership is **indirect** via Store |

### Inventory and transfers

| Model | Purpose | Keys / uniques | Notable |
|-------|---------|----------------|---------|
| `Warehouse` | Stock location | `@@unique([id, storeId])`, `@@unique([storeId, name])` | `organizationId?` (M6 pending); Cascade from Store |
| `InventoryBalance` | On-hand + reserved | `@@unique([warehouseId, skuId])` | `organizationId?`; CHECKs M10; **no** movements relation |
| `StockMovement` | Stock-activity ledger | Indexes on warehouse/sku/time, references | FKs to Warehouse, Sku, User (Restrict); **no** balance FK; see §7 immutability |
| `StockTransfer` | Transfer header | Status lifecycle | `organizationId?`, `storeId?`; warehouses Restrict |
| `StockTransferLine` | Transfer lines | `@@unique([transferId, skuId])` | Cascade on transfer |

### Sales and purchasing

| Model | Purpose | Keys / uniques | Notable |
|-------|---------|----------------|---------|
| `SalesOrder` | Counter + POS | `@@unique([storeId, receiptNumber])`, `@@unique([storeId, idempotencyKey])` | `organizationId?`; optional `customerId` (SetNull); channel; payment fields; status |
| `SalesOrderLine` | Lines | `@@unique([orderId, skuId])` | qty + unitPrice; Cascade on order |
| `Customer` / `Supplier` | Records | Indexed by store | Direct Store FK (Cascade); **no** `organizationId`; org path is Store → Organization |
| `PurchaseOrder` (+ Line) | Purchasing | Line unique per PO×SKU | `organizationId?`; Restrict on store/supplier/warehouse |
| `PurchaseReceipt` (+ Line) | Receives | Unique receipt×PO line | **No** org/store columns; tenant path is Receipt → PurchaseOrder → Store → Organization |

### Supporting

| Model | Notes |
|-------|-------|
| `RateLimitBucket` | String PK = `policy:subject:windowSlot`; `count`, `expiresAt`; no org/store FK (see §6) |

---

## 5. Entity-relationship diagrams

### Diagram notation

- Edges below are **Prisma / database foreign-key relationships** with verified cardinalities and optionality.
- They do **not** depict application authorization (`canInStore`, org roles), workflow sequencing, or logical links that lack an FK (for example InventoryBalance ↔ StockMovement).
- Composite same-organization FKs (price/config/barcode) are summarized in prose under diagram 5.2; Mermaid ER syntax cannot fully express composite FK pairs.

### 5.1 Identity, organisation, store

```mermaid
erDiagram
  Organization ||--o{ OrganizationMember : has
  Organization ||--o| Subscription : has
  Organization ||--o{ Store : owns
  User ||--o{ OrganizationMember : joins
  User ||--o{ StoreMember : assigned
  User ||--o{ Store : created
  Store ||--o{ StoreMember : members
  Store ||--o{ Warehouse : locations
```

`Store.createdById` is required → User (`User ||--o{ Store`). Store deletion does not cascade to User; the creator FK has no `onDelete` override in schema (Prisma default Restrict for required relations).

### 5.2 Catalogue and pricing

```mermaid
erDiagram
  Organization ||--o{ Category : owns
  Organization ||--o{ Product : owns
  Organization ||--o{ Sku : owns
  Organization ||--o{ ProductBarcode : owns
  Category o|--o{ Product : classifies
  Product ||--o| Sku : identified_by
  Sku ||--o{ ProductBarcode : barcodes
  Product ||--o{ ProductStoreConfiguration : enabled_at
  Store ||--o{ ProductStoreConfiguration : configures
  Store ||--o{ StoreSkuSellPrice : prices
  Sku ||--o{ StoreSkuSellPrice : priced_as
```

- `Product.categoryId` is optional → `Category o|--o{ Product`.
- `Product ||--o| Sku` reflects `Sku @@unique([productId])` (at most one Sku per Product).
- Composite FKs force `ProductStoreConfiguration` and `StoreSkuSellPrice` rows to keep product/sku and store in the **same** organization.

### 5.3 Warehouse, balance, stock movement

```mermaid
erDiagram
  Store ||--o{ Warehouse : has
  Warehouse ||--o{ InventoryBalance : holds
  Sku ||--o{ InventoryBalance : tracked
  Warehouse ||--o{ StockMovement : ledger
  Sku ||--o{ StockMovement : ledger
  User ||--o{ StockMovement : created
```

**No** Prisma relation between `InventoryBalance` and `StockMovement`. Alignment is logical via `(warehouseId, skuId)`.

### 5.4 Purchasing and receiving

```mermaid
erDiagram
  Store ||--o{ PurchaseOrder : places
  Store ||--o{ Supplier : vendors
  Supplier ||--o{ PurchaseOrder : supplies
  Warehouse ||--o{ PurchaseOrder : receives_into
  PurchaseOrder ||--o{ PurchaseOrderLine : lines
  Sku ||--o{ PurchaseOrderLine : ordered
  PurchaseOrder ||--o{ PurchaseReceipt : receipts
  PurchaseReceipt ||--o{ PurchaseReceiptLine : lines
  PurchaseOrderLine ||--o{ PurchaseReceiptLine : fulfilled_by
  User ||--o{ PurchaseReceipt : received_by
```

Receipt ownership of tenant context is **indirect**: `PurchaseReceipt` → `PurchaseOrder` (Restrict) → `Store` → `Organization`. Lines cascade from receipt header; each line Restrict-references a `PurchaseOrderLine`.

### 5.5 Sales, POS, customers

```mermaid
erDiagram
  Store ||--o{ SalesOrder : records
  Store ||--o{ Customer : buyers
  Warehouse ||--o{ SalesOrder : fulfils_from
  Customer o|--o{ SalesOrder : optional
  SalesOrder ||--o{ SalesOrderLine : lines
  Sku ||--o{ SalesOrderLine : sold
  User ||--o{ SalesOrder : created
```

`SalesOrder.customerId` is optional (`Customer o|--o{ SalesOrder`); `onDelete: SetNull`.

### 5.6 Subscription / billing

```mermaid
erDiagram
  Organization ||--o| Subscription : billed_as
```

Stripe customer/subscription ids live primarily on `Subscription` (unique). Legacy duplicates may remain on `User` and are not the entitlement SoT.

---

## 6. Multi-tenancy and data ownership

### Ownership layers

| Layer | Meaning | Examples |
|-------|---------|----------|
| **Direct DB tenant FK** | Required `organizationId` (and usually Org FK / composite org FK) | OrganizationMember, Subscription, Store, Category, Product, Sku, ProductBarcode, StoreSkuSellPrice, ProductStoreConfiguration |
| **Indirect via parent FK** | No org column; tenant reachable only through ancestors | Supplier, Customer, CatalogueImportMappingProfile → Store → Organization; PurchaseReceipt(+Line) → PurchaseOrder → Store → Organization |
| **Denormalized optional org** | Nullable `organizationId` written by application; not yet NOT NULL / composite org FK (M6/M7) | Warehouse, InventoryBalance, StockMovement, StockTransfer(+Line), SalesOrder(+Line), PurchaseOrder(+Line) |
| **Non-tenant / subject-keyed** | No org/store FK; keys encode other dimensions | RateLimitBucket; AuthToken (user-scoped); OAuthState |

Also nullable: `StockTransfer.storeId` (M5 expand).

### Patterns (detail)

| Pattern | Models | Enforcement |
|---------|--------|-------------|
| Required `organizationId` + Org FK | Membership, Subscription, Store, catalogue, price/config | **Database** |
| Composite `(entityId, organizationId)` uniques + composite FKs | Store/Sku/Category/Product ids; price & store-config | **Database** (cross-org join prevention) |
| Store FK only (indirect org) | Supplier, Customer, CatalogueImportMappingProfile | DB enforces Store parent; **application** must keep store queries tenant-correct |
| Receipt via PO only | PurchaseReceipt, PurchaseReceiptLine | DB enforces PO/line parents; **no** direct store/org columns |
| Nullable denormalized `organizationId` | Ops inventory/sales/PO tables listed above | Application writes; incomplete DB tenant contract until M6/M7 |

### RateLimitBucket keys and tenancy

`RateLimitBucket` has **no** `organizationId` / `storeId` foreign key. That does **not** mean a single shared counter for the whole platform.

- Primary key is constructed in application code as  
  `{policy.name}:{normalizedSubject}:{windowSlot}`  
  (`server/security/rate-limit/check.ts` `bucketId`).
- Policies are auth abuse controls (`auth:login:ip`, `auth:register:email`, …) in `policies.ts`.
- **Subject** is typically a client IP or normalized email — resource/abuse context, **not** an organization id.
- The table is **shared across instances** (Postgres-backed fixed windows) so limits apply under serverless concurrency.
- Buckets are therefore **partitioned by policy + subject + time window**. Email/IP subjects may correlate with users who belong to orgs, but the schema does **not** establish tenant isolation for these rows.

### Membership

- **OrganizationMember** — authority (role + status).
- **StoreMember** — assignment for OPERATORs; insufficient alone for authz (application rule; see Document 02).

### Classification

1. **Database-enforced tenant boundaries:** catalogue + store + price/config composite integrity; store belongs to one org (Restrict delete).
2. **Indirect DB parent chains:** store-scoped masters and purchase receipts inherit tenant context only through Store / PurchaseOrder parents.
3. **Application-enforced:** store-scoped queries; copying `organizationId` onto ops rows; denying cross-store warehouse use.
4. **Incomplete DB boundary:** nullable ops `organizationId`; receipts without org/store columns; RateLimitBucket without tenant FK (subject-keyed instead).

**Do not claim complete database-level tenant isolation for all operational tables.**

---

## 7. Inventory data model and integrity

### Structure

- One `InventoryBalance` per `(warehouseId, skuId)`.
- Fields: `quantityOnHand`, `quantityReserved` (available = on-hand − reserved in application).
- DB CHECKs (migration `20261002100700_m10_inventory_balance_invariant`):
  - `quantityOnHand >= 0`
  - `quantityReserved >= 0`
  - `quantityReserved <= quantityOnHand`

### StockMovement — ledger usage versus immutability

Domain modules treat `StockMovement` as a **historical stock-activity ledger**: writers insert rows with signed `quantityDelta` and before/after on-hand snapshots. `movementType` values: `OPENING_STOCK`, `RECEIPT`, `ADJUSTMENT`, `TRANSFER_OUT`, `TRANSFER_IN`, `SALE`. Optional `referenceType` / `referenceId` link to documents.

**Immutability is not database-guaranteed.** Inspected evidence:

| Mechanism | Finding |
|-----------|---------|
| PostgreSQL triggers / row-level immutability constraints | **None** found in migrations for `StockMovement` |
| Restricted UPDATE/DELETE grants on the table | **Not** declared in repository migrations |
| Prisma / schema restrictions preventing update/delete | Ordinary table; FK `onDelete: Restrict` on warehouse/sku/user only prevents deleting **parents** while movements exist |
| Application production writers | `applyStockChange` and `consumeReservedStock` call `stockMovement.create` only |
| Application delete/update of movements | **No** production updater found; `deleteMany` appears in **test cleanup** only |

**Conclusion:** append-oriented **write convention** and design intent — not a guarantee that existing movement rows cannot be updated or deleted by a privileged DB client, raw SQL, or future code. Parent `RESTRICT` protects referenced warehouses/skus from deletion while movements exist; it is **not** a retention or immutability policy for the ledger rows themselves.

### Reservation versus physical movement (implementation)

| Operation | Module | On-hand | Reserved | Creates `StockMovement`? |
|-----------|--------|---------|----------|---------------------------|
| `reserveQuantity` | `server/inventory/reserve-stock.ts` | Unchanged | ↑ | **No** |
| `releaseReservedQuantity` | same | Unchanged | ↓ | **No** |
| `consumeReservedStock` | same | ↓ | ↓ (single UPDATE) | **Yes** |
| `applyStockChange` | `server/inventory/apply-stock-change.ts` | Δ or set-to | Unchanged (must remain ≤ on-hand) | **Yes** |

Transfers: ship uses `applyStockChange` `TRANSFER_OUT`; receive uses `TRANSFER_IN`. Purchasing receive uses `RECEIPT` via `applyStockChange`. POS/counter fulfill use reserve then consume (`SALE`).

### Transfers

Same-store only is an **application** rule (`TRANSFER_CROSS_STORE`), not a DB CHECK comparing warehouse store ids.

---

## 8. Sales, POS and financial records

### Persistence model

There is **no** separate `Payment` or `Receipt` table.

`SalesOrder` holds:

- Lifecycle: `status` (`DRAFT` / `CONFIRMED` / `FULFILLED` / `CANCELLED`) + audit user/timestamps.
- `channel`: `COUNTER_ORDER` / `POS`.
- Tender: `paymentMethod` (`CASH` / `MOBILE_MONEY` / `CARD`), `amountTendered`, `changeDue`, `discountAmount`, `paymentReference`.
- POS: `receiptNumber`, `idempotencyKey`, `idempotencyPayloadHash`.

`SalesOrderLine` stores committed `quantity` and `unitPrice` (snapshot at sale; not a live price FK).

### Uniques (database only)

- `(storeId, receiptNumber)` — multiple NULLs allowed (non-POS).
- `(storeId, idempotencyKey)` — multiple NULLs allowed; POS supplies non-null keys.

These uniques alone do **not** define full idempotent checkout behaviour (see below).

### POS idempotency guarantee boundaries

| Layer | What it provides | What it does not provide alone |
|-------|------------------|--------------------------------|
| DB `@@unique([storeId, idempotencyKey])` | At most one non-null key per store; concurrent inserts race to one winner | Payload equivalence; successful HTTP replay; stock/payment semantics |
| App payload hash (`idempotencyPayloadHash` = SHA-256 of canonical checkout body) | Detects key reuse with a **different** payload → `IDEMPOTENCY_KEY_REUSE` | Uniqueness; concurrent insert arbitration |
| App replay (`completePosSale` in `pos-checkout.ts`) | Pre-check existing POS sale by store+key; on unique violation after failed txn, reload and replay if hash matches | Persistence without the unique index |
| `$transaction` around create + reserve/consume | Atomic order+stock for a **new** checkout | Idempotency by itself — a replay returns the stored sale **outside** re-running stock mutations when the pre-check/race path hits an existing row |

Summary: **complete POS idempotency** is the composition of uniqueness + hash binding + replay/conflict handling + transactional first write. Documenting only the unique constraint would overstate the guarantee.

### What this is not

Recording `MOBILE_MONEY` / `CARD` is **tender metadata**, not M-Pesa STK, card-terminal, or gateway integration. No eTIMS/fiscal tables found.

### Link to inventory

Stock effects are not FK-coupled to lines. Movements reference the order via `referenceType` / `referenceId` when writers set them (POS/counter consume paths).

---

## 9. Database integrity and constraints

### Database-enforced (selected)

| Mechanism | Examples |
|-----------|----------|
| PK | cuid string ids |
| FK + onDelete | Cascade memberships/lines/store children; Restrict catalogue/org deletes, stock docs, movements’ parents; SetNull `SalesOrder.customerId` |
| Composite FK | Price/config/barcode → same-org Store/Sku/Product |
| Unique | Org member, subscription/org, sku/product, balance warehouse×sku, POS receipt/idempotency |
| CHECK | M10 balance invariant; M4 `unitPrice > 0`; M8b `isStockable` ↔ `type = stocked` |
| Enum | Prisma enums → Postgres enums |

`onDelete: Restrict` means PostgreSQL **rejects deleting a referenced parent** while child rows exist. It does **not** freeze child rows against UPDATE/DELETE, and it is **not** a data-retention policy.

### Application-enforced (selected)

| Rule | Where |
|------|-------|
| Org/store authorization | `canInStore`, catalogue context |
| Opening stock before sale | POS/order commands |
| Discrete vs measured quantities | quantity-policy / validations |
| Same-store transfers | transfer-commands |
| POS server prices / payment settle / discount policy | pos-checkout |
| POS idempotent replay + payload-hash conflict | pos-checkout (beyond DB unique) |
| Plan store/seat limits | billing entitlements |
| Non-negative available for reserve | reserveQuantity before CHECK |
| StockMovement insert-only convention | inventory writers (not DB-enforced) |

Interactive `$transaction` + `FOR UPDATE` are **runtime** integrity tools, not schema declarations.

---

## 10. Migration and schema evolution

- Migrations are timestamped SQL under `prisma/migrations/`.
- Deploy: `package.json` `"build"` = `prisma generate && prisma migrate deploy && next build`; Vercel uses `npm run build`.
- Notable arcs: init → warehouses/catalogue/inventory → orders/pricing/purchasing → organization foundation → composite FK Release 1 (M1–M5, M8, M10) → POS channel/payment/idempotency → quantity mode → barcodes.
- Comments in schema explicitly defer **M6** (Warehouse org NOT NULL + FK) and **M7** (ops org NOT NULL + composite FKs).
- `prisma/rollbacks/*.down.sql` may exist for manual recovery; not auto-applied by Prisma.
- Seed (`prisma/seed.ts`): modes `explore` / `empty` / `client` via `SEED_MODE` — fixtures only; not production schema.

No schema/migration divergence audit against a live DB was performed in this documentation pass.

---

## 11. Data lifecycle and deletion behaviour

| Behaviour | Evidence | Interpretation |
|-----------|----------|----------------|
| Cascade | Org→members/subscription; Store→warehouses/suppliers/customers/members/import profiles; parent→lines; Sku→barcodes; Store→price/config (composite) | Deleting the parent removes children |
| Restrict | Org←Store/catalogue; Warehouse/Sku←balances/movements; Store←sales/PO headers; PO←PurchaseReceipt; PO line←receipt line | Blocks parent delete while references exist; **not** child immutability or retention |
| SetNull | `SalesOrder.customerId` | Customer delete clears optional FK on orders |
| Soft delete | **No** `deletedAt` fields found | Status fields are not a soft-delete framework |
| Status archival | Product/Category/User/Org/warehouse/store/supplier/customer status; document enums | Operational deactivation, not proven legal retention |
| Ledger durability intent | StockMovement writers insert; parent Restrict; tests may `deleteMany` | Durable **by convention**; see §7 |

No formal data-retention or GDPR purge policy is encoded in the schema.

---

## 12. Observations and design considerations

### Strengths

- Clear org catalogue boundary with composite FKs for price/config.
- Inventory dual enforcement (app locks + M10 CHECKs).
- POS uniqueness at DB level composed with app hash/replay for checkout idempotency.
- Stock ledger with before/after snapshots and insert-oriented writers.
- Explicit separation of auth identity vs org authority vs legacy User columns (via comments + application SoT).

### Constraints / debt

- Nullable operational `organizationId` / transfer `storeId` until M6/M7.
- PurchaseReceipt tenant path is indirect only (no org/store columns).
- StockMovement immutability is conventional, not trigger/permission enforced.
- No AuditLog / notification tables.
- Legacy User billing/role columns coexist with Subscription / OrganizationMember.
- `TrackingPolicy` lot/serial enum exists without lot/serial tables.
- Supplier/Customer/CatalogueImportMappingProfile org ownership is store-mediated.

### Verified vs future

The above are **current** characteristics. Completing Release 2 contracts, adding audit tables, ledger immutability controls, or payment-provider schemas would be **future** work — not present here.

---

## 13. Evidence table

| Claim | Source | Relevant location | Establishes |
|-------|--------|-------------------|-------------|
| Org 0..1 Subscription | `prisma/schema.prisma` | `Organization` L145; `Subscription.organizationId` `@unique` L174 | DB cardinality |
| Product 0..1 Sku | `prisma/schema.prisma` | `Sku @@unique([productId])` L480 | DB cardinality |
| Optional Product.category | `prisma/schema.prisma` | `categoryId String?` L439–440 | DB optionality |
| Optional SalesOrder.customer | `prisma/schema.prisma` | `customerId String?` + SetNull L672, L700 | DB optionality |
| No StockMovement→Balance FK | `prisma/schema.prisma` | `StockMovement` L583–608 (Warehouse/Sku/User only) | Schema |
| No StockMovement immutability trigger | `prisma/migrations/**` | Movement create SQL; no UPDATE/DELETE triggers found | Absence of DB immutability |
| Movement create-only in domain | `apply-stock-change.ts`, `reserve-stock.ts` | `stockMovement.create` | Application convention |
| Movement deletes in tests | e.g. `inventory-invariant.postgres.test.ts` | `stockMovement.deleteMany` | Rows are deletable via Prisma |
| M10 CHECKs | `…/20261002100700_m10_inventory_balance_invariant` | CHECK on on-hand / reserved | DB guarantee |
| unitPrice > 0 | `…/20261002100300_m4_…` | `StoreSkuSellPrice_unitPrice_positive` | DB guarantee |
| isStockable ↔ type | `…/20261002100600_m8b_…` | `Product_isStockable_matches_type` | DB guarantee |
| Reserve/release without movement | `server/inventory/reserve-stock.ts` | `reserveQuantity` L125–149 | Application behaviour |
| Consume/apply create movements | `reserve-stock.ts` ~L255; `apply-stock-change.ts` ~L107 | Application + DB rows |
| RateLimit bucket id shape | `server/security/rate-limit/check.ts` | `bucketId` → `policy:subject:slot` | Application keying |
| RateLimit no tenant FK | `prisma/schema.prisma` | `RateLimitBucket` L883–889 | Schema |
| POS unique key | `prisma/schema.prisma` | `@@unique([storeId, idempotencyKey])` L709 | DB uniqueness only |
| POS hash + replay | `server/pos/pos-checkout.ts`, `pos-idempotency.ts` | `replayOrConflict`, `$transaction` | Application idempotency semantics |
| PurchaseReceipt indirect tenancy | `prisma/schema.prisma` | Receipt L790–804; no org/store fields | Indirect parent path |
| Nullable ops org ids | `prisma/schema.prisma` | e.g. Warehouse L340–341; M6/M7 comments | Incomplete DB tenant contract |
| No AuditLog / soft delete | `prisma/schema.prisma` | No `AuditLog`; no `deletedAt` | Absence verified |
| Build migrate sequence | `package.json`; `vercel.json` | generate → migrate deploy → next build | Deploy mechanism |

---

## 14. Topics deferred to later documents

| Topic | Better home |
|-------|-------------|
| Authz matrices / route gates | Security & multi-tenancy doc |
| Full POS transaction narrative | POS integrity / ops runbook |
| API endpoint catalogue | API reference |
| Backup/RPO, Neon ops | Operational runbook |
| ADR register | Architecture decision log |

---

*End of Data Model and Database Design.*
