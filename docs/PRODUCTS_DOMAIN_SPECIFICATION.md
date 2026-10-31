# Products Domain Specification

Status: **Specification — Phase 2 source of truth (not yet implemented)**
Date: 2026-10-02
Supersedes, where they conflict: `docs/CATALOGUE_PHASE1.md`, the lifecycle matrix in
`docs/INVENTORY_PHASE1.md` (lines 52–60), and the "missing price does not block sale" rule in
`docs/PRICING_PHASE1.md` (line 50) / `docs/ORDERS_PHASE1.md` (lines 28–30).

## How to read this document

Every rule carries one of four labels:

| Label | Meaning |
|---|---|
| **[FACT]** | Verified current behaviour, with repository or database evidence. |
| **[TARGET]** | The decided target behaviour. Not implemented unless also marked [FACT]. |
| **[OPEN]** | A decision that remains unresolved; see §23. |
| **[CONFLICT]** | The current implementation (or existing docs) contradicts the target. It must be resolved during implementation, not silently. |

Evidence references use `path:line` against the working tree on 2026-10-02. Database facts come
from read-only queries against the local development database (8 organizations, 8 stores,
4 products, 4 SKUs, 1 category, 3 inventory balances, 3 stock movements, 0 order/PO/transfer
lines, 0 prices, 0 mapping profiles).

---

## 1. Purpose and scope

This document defines what a Product is in BKG Stock, what it owns, which rules must always
hold, and how other domains interact with it. It is written so that an implementing engineer
does not need to invent business rules.

**In scope:** Product, SKU, Category, ProductStoreConfiguration, product lifecycle, tenant
isolation for catalogue data, catalogue authorization, product import/export, product history,
the Product Hub composition, and the contracts that Inventory, Sales, Purchasing, Transfers and
Pricing must honour when they reference catalogue data.

**Out of scope:** variants and multiple SKUs per product, lot/serial/expiry tracking, price
history, supplier–product relationships, units of measure, and the internal design of other
domains, except where they must check catalogue rules.

---

## 2. Domain boundaries

| Concept | Owns | References | Must not own |
|---|---|---|---|
| **Organization** (tenant) | stores, categories, products, SKUs, product history | — | — |
| **Product** | name, description, category assignment, type (stockability), tracking requirement, sellable/purchasable capability, lifecycle status | Organization, Category | quantities, prices, costs, warehouses, store availability, document lines |
| **SKU** | operational identity (`id`), business code | Product, Organization | quantities, prices, store flags |
| **Category** | name, parent, sort order, status | Organization, parent Category | product lifecycle or capabilities |
| **ProductStoreConfiguration (PSC)** | per-store availability (`enabled`, `salesEnabled`, `purchasingEnabled`), reorder planning values (see §12) | Product, Store | identity, price, quantities |
| **StoreSkuSellPrice** (Pricing) | current default sell price per Store × SKU | Store, SKU | charged price (lives on the order line) |
| **Inventory** | balances, movement ledger, reservations | SKU, Warehouse | product identity, prices |
| **Sales** | sales orders, charged unit price | SKU, Store, Warehouse, Customer | current price, product identity |
| **Purchasing** | purchase orders, receipts, unit cost | SKU, Store, Warehouse, Supplier | product identity, sell price |
| **Transfers** | transfers between warehouses of one store | SKU, Warehouses | product identity |

**[FACT]** Product never had a `storeId`. `catalogue_phase1` created a global catalogue, and
`catalogue_organization` scoped it to Organization (migrations `20260909043100_catalogue_phase1`,
`20260921140000_catalogue_organization`).

**[FACT]** Downstream models reference `skuId`, never `productId`: `InventoryBalance`,
`StockMovement`, `StockTransferLine`, `SalesOrderLine`, `PurchaseOrderLine`, `StoreSkuSellPrice`
(`prisma/schema.prisma:451–730`). The only downstream model that references `productId` is PSC
(`schema.prisma:733–750`).

---

## 3. Domain terminology

| Term | Definition |
|---|---|
| **Catalogue** | The organization's set of Categories, Products and SKUs. One catalogue per organization, shared by all its stores. |
| **Product** | Catalogue master data describing something the organization deals in: what it is, how it is classified, whether it is inventory-managed, whether it may be bought or sold at all, and where it is in its lifecycle. |
| **SKU** | The operational unit that stock, sales, purchasing, transfers and prices reference. Identity is the immutable `id`; the `code` is a business identifier. Phase 1: exactly one per Product. |
| **Category** | An organization-scoped classification node in a tree. |
| **Store** | An organization's operating unit (location/business). Owns warehouses, customers, suppliers and documents. |
| **ProductStoreConfiguration (PSC)** | The record that makes a catalogue product available in one store, with that store's sale/purchase permissions and reorder values. |
| **StoreSkuSellPrice** | The current default selling price for one SKU in one store. Owned by Pricing. |
| **Inventory** | The domain owning stock quantities (balances), reservations and the movement ledger per Warehouse × SKU. |
| **Commitment** | The step at which the business promises something that must later be physically completed: confirming a sales order, ordering a purchase order, or shipping a transfer. |
| **Execution** | The physical completion of a commitment: fulfilling an order, receiving a PO, receiving a transfer, or cancelling. |
| **Lifecycle** | The Product's status (`draft`, `active`, `inactive`, `discontinued`, `archived`) and the allowed transitions between them. |
| **Used SKU** | A SKU that has operational history (definition in §10). |
| **Open document** | A sales order, purchase order or transfer that is not in a terminal state (definition in §7.4). |

**[CONFLICT] Terminology.** The brief refers to `Store.salesEnabled` and `Store.purchasingEnabled`.
These fields do not exist on `Store` (`schema.prisma:270–294`). They live on
`ProductStoreConfiguration` (`schema.prisma:739–741`). This document always uses
`PSC.salesEnabled` / `PSC.purchasingEnabled`.

---

## 4. Entity model

Legend: `owns ▶` means the parent owns the child's lifecycle; `→` means a reference.

```text
Organization
├─owns▶ Category ──→ parent Category (same org)
├─owns▶ Product ──→ Category (same org, optional)
│        └─owns▶ SKU   (Phase 1: exactly 1; target-compatible with N)
├─owns▶ ProductHistoryEvent  (TARGET, §16)
└─owns▶ Store
          ├─owns▶ ProductStoreConfiguration ──→ Product (same org — TARGET DB constraint)
          ├─owns▶ StoreSkuSellPrice ──→ SKU (same org — TARGET DB constraint)   [Pricing]
          ├─owns▶ CatalogueImportMappingProfile  (FACT today; TARGET: owned by Organization, §15)
          └─owns▶ Warehouse
                    ├─ InventoryBalance ──→ SKU         [Inventory]
                    └─ StockMovement   ──→ SKU         [Inventory]

SalesOrder (Store, Warehouse) ─ SalesOrderLine ──→ SKU          [Sales]
PurchaseOrder (Store, Warehouse) ─ PurchaseOrderLine ──→ SKU    [Purchasing]
   └─ PurchaseReceipt ─ PurchaseReceiptLine ──→ PurchaseOrderLine
StockTransfer (Warehouse → Warehouse, same store) ─ StockTransferLine ──→ SKU  [Transfers]
```

**[FACT] Current database constraints** (from `pg_constraint`):

| Table | Organization integrity in the database |
|---|---|
| Category | `organizationId` FK; parent FK is composite `(parentId, organizationId) → Category(id, organizationId)` |
| Product | `organizationId` FK; category FK is composite `(categoryId, organizationId) → Category(id, organizationId)` |
| Sku | `organizationId` FK; product FK is composite `(productId, organizationId) → Product(id, organizationId)` |
| ProductStoreConfiguration | `productId → Product(id)` and `storeId → Store(id)`, single-column. **No organization constraint.** |
| StoreSkuSellPrice | `skuId → Sku(id)` and `storeId → Store(id)`, single-column. **No organization constraint.** |
| InventoryBalance, StockMovement | `skuId → Sku(id)` and `warehouseId → Warehouse(id)`. **No organization constraint.** |
| SalesOrderLine, PurchaseOrderLine, StockTransferLine | `skuId → Sku(id)` plus the parent document FK. **No organization constraint.** |
| Store | `organizationId` FK. **No `UNIQUE (id, organizationId)`**, which any composite FK to Store would require. |
| Warehouse | `storeId → Store(id)` ON DELETE CASCADE. No `organizationId` column. |

---

## 5. Aggregate boundaries

| Aggregate root | Contains | Invariants enforced inside the aggregate |
|---|---|---|
| **Product** | Product, its SKU(s) | Same organization for Product and SKU; SKU code format and org uniqueness; SKU code immutability once used (needs a usage query, §10); lifecycle transitions and preconditions (§7); type/stockability change guards (§11); tracking restricted to `none` until supported (§11); one history event per state-changing command (§16). |
| **Category** | Category node | Same organization as parent; no cycles; sibling-name uniqueness; archived nodes accept no children (§14). The tree as a whole is validated by the Category service, because cycle checks span nodes. |
| **ProductStoreConfiguration** | PSC row | Product and Store in the same organization; one row per Product × Store; flags meaningful only while `enabled` (§12). Separate aggregate from Product because it is store-scoped and changes independently. |
| **StoreSkuSellPrice** (Pricing) | Price row | Store and SKU in the same organization; non-negative decimal. Owned by Pricing, not Products. |

Cross-aggregate rules, such as archive preconditions, are checked by the Product service
through query contracts exposed by the owning domains (§18). The Product aggregate does not
read other domains' tables directly.

---

## 6. Invariants

Each invariant is testable. "Enforced by" states the target enforcement point. [FACT] means it
holds today at that level.

| # | Invariant | Enforced by | Today |
|---|---|---|---|
| I1 | A Product belongs to exactly one Organization, and it never changes. | DB FK + no update path | [FACT] FK `Product_organizationId_fkey`; no service updates `organizationId` |
| I2 | A SKU belongs to exactly one Product in the same Organization. | DB composite FK | [FACT] `Sku_productId_organizationId_fkey` |
| I3 | Phase 1: a Product has exactly one SKU. | DB unique `Sku(productId)` + creation in one transaction | [FACT] `schema.prisma:442`; `product-service.ts:213–251` |
| I4 | A SKU code is unique within its Organization (after normalization). | DB unique `(organizationId, code)` | [FACT] `schema.prisma:444` |
| I5 | A SKU code matches `^[A-Z0-9._-]{1,64}$` after trim + uppercase. | Validation | [FACT] `server/catalogue/sku-normalize.ts:3–11` |
| I6 | A used SKU's code cannot change. | Product service + usage query | [CONFLICT] not enforced (`product-service.ts:410–422`) |
| I7 | A Product's category belongs to the same Organization. | DB composite FK | [FACT] `Product_categoryId_organizationId_fkey` |
| I8 | A Category's parent belongs to the same Organization. | DB composite FK | [FACT] `Category_parentId_organizationId_fkey` |
| I9 | A PSC references a Product and Store of the same Organization. | DB (target) + service | [CONFLICT] service only (`store-config-service.ts`); no DB constraint |
| I10 | A StoreSkuSellPrice references a Store and SKU of the same Organization. | DB (target) + service | [CONFLICT] service only (`pricing-service.ts:131–137`) |
| I11 | Inventory balances, movements and document lines reference a SKU of the Store's Organization. | Service (current); DB is [OPEN] (§9.4) | [FACT] service only; local DB has 0 violations |
| I12 | Product and SKU hold no quantities, prices or costs. | Schema | [FACT] `schema.prisma:397–447` |
| I13 | A Product without a PSC row for a store is not available in that store. | All gates | [FACT] the inventory gate treats a missing PSC as disabled (`inventory-commands.ts:88`). [CONFLICT] the sale/purchase pre-checks let a missing PSC pass (`order-commands.ts:154`, `purchase-order-commands.ts:177`); the result is still blocked downstream. |
| I14 | A `non_stocked` product never has inventory balances or movements. | Inventory gate + type-change guard | [FACT] gate blocks (`inventory-commands.ts:80–85`); [CONFLICT] type can be switched with stock present (§11) |
| I15 | Lifecycle status is evaluated at commitment, not at execution. | Sales/Purchasing/Transfer commands | [CONFLICT] evaluated at execution (§8) |
| I16 | An archived product has zero on-hand and zero reserved in every warehouse of the organization, and appears on no open document. | Product service archive precondition | [CONFLICT] no preconditions (`product-service.ts:442–477`) |
| I17 | Category sibling names are unique, case-insensitively, within the same parent and organization (archived siblings included). | DB (target) + service | Service only (`category-tree.ts:33–43`, `category-service.ts:98–108`) |
| I18 | A category cannot be its own ancestor. | Service (cycle check) | [FACT] `category-tree.ts:13–31`, `category-service.ts:226–236` |
| I19 | An archived category accepts no new children and no new product assignments. | Category/Product services | Partly: create blocks it (`category-service.ts:89–95`); [CONFLICT] move does not (`category-service.ts:218–224`) |
| I20 | Every catalogue write runs in exactly one tenant context, derived from the Store whenever a Store is involved. | Tenant resolver | [CONFLICT] mixed cookie/store resolution (§9) |
| I21 | Every state-changing catalogue command writes exactly one append-only history event in the same transaction. | Product/PSC services | [CONFLICT] no history exists |
| I22 | `trackingPolicy` is `none` for every product until Inventory enforces lot/serial. | Validation | [CONFLICT] lot/serial are selectable (`ProductFormPanel.tsx:147–160`); local DB: all 4 products `none` |

---

## 7. Lifecycle specification

### 7.1 State definitions

| State | Business meaning |
|---|---|
| `draft` | The catalogue definition is incomplete and not commercially available. No operational use. |
| `active` | Eligible for new business, subject to store enablement, capability flags, pricing and inventory rules. |
| `inactive` | Temporarily not eligible for new commitments. Previously committed documents may complete. Stock is kept. |
| `discontinued` | Permanently not eligible for new commitments. Previously committed documents may complete. Remaining stock may exist; **new sales are blocked**. |
| `archived` | Retired. Kept for history, hidden from normal lists, no operational use. Restorable to `inactive`. |

**[FACT]** `ProductStatus` enum (`schema.prisma:43–49`) contains exactly these five values. No new
states are introduced.

### 7.2 Transition table

| From \ To | draft | active | inactive | discontinued | archived |
|---|---|---|---|---|---|
| **draft** | — | ✅ activate | ❌ | ❌ | ✅ archive |
| **active** | ❌ | — | ✅ deactivate | ✅ discontinue | ❌ |
| **inactive** | ❌ | ✅ activate | — | ✅ discontinue | ❌ |
| **discontinued** | ❌ | ❌ | ❌ | — | ✅ archive |
| **archived** | ❌ | ❌ | ✅ **restore** | ❌ | — |

**[FACT]** Current table (`server/catalogue/lifecycle.ts:3–9`):
`draft→[active, archived]`, `active→[inactive, discontinued]`, `inactive→[active, discontinued]`,
`discontinued→[archived]`, `archived→[]`.

**Differences between current and target:**

| Difference | Evidence | Label |
|---|---|---|
| `archived → inactive` (restore) does not exist; `archived` is terminal today. | `lifecycle.ts:8` | [CONFLICT] |
| No `restore` lifecycle action exists; the action map only has activate, deactivate, discontinue, archive. | `product-service.ts:432–440`; route `app/api/catalogue/products/[id]/lifecycle/route.ts` | [CONFLICT] |
| All other transitions match. | `lifecycle.ts:4–7` | [FACT] |

Neither the current nor the target table allows any transition back to `draft`. **[TARGET]**
Draft exists only before first activation.

### 7.3 Transition preconditions

| Transition | Preconditions [TARGET] |
|---|---|
| draft → active | Product has a SKU with a valid code. (`name` is already required at creation.) No price or PSC is required to activate. |
| draft → archived | None beyond being draft. A draft has no operational history, because every gate blocks draft. |
| active ↔ inactive | None. Open commitments continue (§8). |
| active/inactive → discontinued | None. Open commitments continue (§8). |
| discontinued → archived | Archive preconditions (§7.4) must hold. |
| archived → inactive | The product's category, if any, is not archived; otherwise the category is cleared only by an explicit user choice, never silently. The SKU code must still be unique (always true, since the code never left the SKU). |

**[FACT]** Today no transition checks anything except the transition table
(`product-service.ts:463–475`). The status update is a single `prisma.product.update` with no
transaction and no lock.

### 7.4 Archive preconditions

A product may move to `archived` only when, for its SKU, across **every warehouse in every store
of the organization**:

| Condition | Owning domain | Data that answers it (verified) |
|---|---|---|
| on-hand = 0 | Inventory | `InventoryBalance.quantityOnHand` (`schema.prisma:455`) |
| reserved = 0 | Inventory | `InventoryBalance.quantityReserved` (`schema.prisma:456`) |
| no open sales documents | Sales | `SalesOrderLine.skuId` joined to `SalesOrder.status IN (DRAFT, CONFIRMED)` (`SalesOrderStatus`, `schema.prisma:493–498`; terminal: `FULFILLED`, `CANCELLED`) |
| no open purchase documents | Purchasing | `PurchaseOrderLine.skuId` joined to `PurchaseOrder.status IN (DRAFT, ORDERED, PARTIALLY_RECEIVED)` (`schema.prisma:500–506`; terminal: `RECEIVED`, `CANCELLED`). `PurchaseReceipt` has no status (`schema.prisma:683–697`). |
| no open transfers | Transfers | `StockTransferLine.skuId` joined to `StockTransfer.status IN (DRAFT, IN_TRANSIT)` (`schema.prisma:486–491`; terminal: `COMPLETED`, `CANCELLED`) |

**[TARGET] DRAFT documents count as open.** Draft lines reference the SKU and were validated
against the product. Leaving them would produce documents that can never be confirmed. The
user must cancel the draft, or remove the line, before archiving.

**[TARGET]** "reserved = 0" is implied by "no CONFIRMED sales orders", because reservations are
only created at confirm (`server/orders/order-commands.ts:407`) and only released at fulfil (488)
or cancel (543). It is still checked independently, as a defence against drift.

**[TARGET]** Each check is answered by the owning domain through a query contract (§18). The
Product service must not query `InventoryBalance`, `SalesOrder`, `PurchaseOrder` or
`StockTransfer` directly.

**[TARGET] Concurrency.** The archive check and any commitment for the same SKU must be
serialized, so that an order cannot be confirmed between the check and the status write. This
requires a row lock on the Product (or SKU) row, taken by both the lifecycle transition and the
commitment commands.
**[CONFLICT]** Today the gates read product state with the global client, outside the caller's
transaction (`order-commands.ts:117–147`, `inventory-commands.ts:146–181`).

### 7.5 Cross-domain effects of each state

See §8 for the full operation matrix. Summary:

| State | Stock on hand | Open confirmed SOs | Open ordered POs | In-transit transfers | Price config | PSC config |
|---|---|---|---|---|---|---|
| draft | impossible | impossible | impossible | impossible | editable | editable |
| active | normal | normal | normal | normal | editable | editable |
| inactive | kept; adjust-down only | may be fulfilled | may be received | may be received | editable | editable |
| discontinued | kept; adjust-down only | may be fulfilled | may be received | may be received | editable | editable |
| archived | must be 0 | none (precondition) | none (precondition) | none (precondition) | read-only | read-only (rows kept) |

**[TARGET] Consequence for discontinued stock.** Because new sales and new transfers are blocked
for discontinued products, leftover stock can only be removed through a down adjustment
(write-off). Confirm this with the product owner (§23, D-1).

---

## 8. Transaction and commitment rules

### 8.1 The rule

**[TARGET]** Product lifecycle and capability are evaluated when an operation **creates or
commits** new business. They are not re-evaluated when previously committed business is
**executed**. Execution still validates physical facts: the warehouse is active, the SKU belongs
to the store's organization, there is enough stock, and the document is in the correct state.

### 8.2 Where the gate must run

| Domain | Operation (function) | Kind | Product gate today [FACT] | Product gate target [TARGET] |
|---|---|---|---|---|
| Sales | `createOrder` (`order-commands.ts:228–276`) | draft creation | yes, `assertSkuReadyForSale` (249–251) | **yes** (early feedback) |
| Sales | `updateDraftOrder` (282–360) | draft edit | yes, when lines are supplied (315–324) | **yes** |
| Sales | `confirmOrder` (365–426) | **commitment** (reserves stock, 407) | yes (401–405) | **yes — authoritative gate** |
| Sales | `fulfillOrder` (431–507) | execution | **yes (449–475)** | **no** product status, capability or PSC check; keep warehouse, organization and stock checks |
| Sales | `cancelOrder` (512–569) | execution | no | no |
| Purchasing | `createPurchaseOrder` (`purchase-order-commands.ts:190–241`) | draft creation | yes (210–212) | **yes** |
| Purchasing | `updateDraftPurchaseOrder` (243–319) | draft edit | yes, when lines are supplied (280–289) | **yes** |
| Purchasing | `orderPurchaseOrder` (321–356) | **commitment** (DRAFT→ORDERED) | **no** | **yes — authoritative gate** |
| Purchasing | `receivePurchaseOrder` (380–539) | execution | **yes, inventory gate "receipt" (468–472)** | **no** product status or PSC check; keep warehouse active, stockable type, organization, over-receive |
| Purchasing | `cancelPurchaseOrder` (541–582) | execution | no | no |
| Transfers | `createTransfer` (`transfer-commands.ts:211–265`) | draft creation | yes (225–238) | **yes** |
| Transfers | `updateDraftTransfer` (270–362) | draft edit | yes, when lines are supplied (321–337) | **yes** |
| Transfers | `shipTransfer` (367–458) | **commitment** (DRAFT→IN_TRANSIT, stock leaves) | yes (406–411) | **yes — authoritative gate** |
| Transfers | `receiveTransfer` (463–540) | execution | **yes, `transfer_in` gate (504–509)** | **no** product status or PSC check |
| Transfers | `cancelTransfer` (545–615) | execution (restock) | no (583–594) | no |
| Inventory | `initializeOpeningStock`, `receiveStock` (manual), `adjustStock` | direct commands | yes (`inventory-commands.ts:223, 341, 382, 400`) | yes — these are commitments in themselves |
| Pricing | `setStoreSkuPrice` (`pricing-service.ts:115–167`) | configuration | no (organization only) | archived → reject; all other states allowed (§13) |

### 8.3 Target lifecycle × operation matrix

"Existing" means a document committed before the product left `active`.

| Product state | New SO (create/confirm) | Existing confirmed SO (fulfil) | New PO (create/order) | Existing ordered PO (receive) | New transfer (create/ship) | Existing in-transit transfer (receive) | Adjust up / opening | Adjust down |
|---|---|---|---|---|---|---|---|---|
| draft | ❌ | — | ❌ | — | ❌ | — | ❌ | ❌ |
| active | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| inactive | ❌ | ✅ | ❌ | ✅ | ❌ | ✅ | ❌ | ✅ |
| discontinued | ❌ | ✅ | ❌ | ✅ | ❌ | ✅ | ❌ | ✅ |
| archived | ❌ | n/a — impossible by §7.4 | ❌ | n/a | ❌ | n/a | ❌ | n/a (on-hand is 0) |

Cancellation of any open document is always allowed.

**[FACT] Current gate** (`server/inventory/inventory-commands.ts:72–143`):
- opening, receipt, adjust_up, transfer_in, transfer_out and sale require `status === "active"` and `storeConfigEnabled === true`;
- adjust_down blocks only `draft`;
- every kind requires an active warehouse and a stockable product.

This matches the "new" columns above. It violates the "existing" columns because the same gate
is reused at execution.
**[CONFLICT]** `docs/INVENTORY_PHASE1.md:56` documents the current (execution-time) behaviour.

**[TARGET] Implementation shape.** Split the gate into two functions:
1. A **commitment gate**: lifecycle, capability, PSC and warehouse checks.
2. A **physical gate**: warehouse active, stockable type, organization, stock availability.

Execution paths call only the physical gate.

### 8.4 Store-enablement changes after commitment

**[TARGET]** Disabling a PSC (`enabled`, `salesEnabled` or `purchasingEnabled` set to false)
follows the same rule as lifecycle: it blocks new commitments in that store, and existing
committed documents may complete.
**[FACT]** Today `assertMutationAllowed` re-checks `enabled` at fulfil, receipt and transfer
receipt (`inventory-commands.ts:90–121`).

---

## 9. Tenant isolation model

### 9.1 Authoritative rule [TARGET]

```text
Authenticated user
  → authorized Store (resolveStoreAccess: membership, role, store assignment)
  → Store.organizationId
  → organization-scoped operation
```

1. Any operation that involves a Store (a `storeId` in the path, query or body, or the current
   workspace store) takes its organization **only** from `Store.organizationId`.
2. Organization-level catalogue operations from the workspace (product edit, SKU change,
   lifecycle, categories, import preview) pass the **current workspace store**, and resolve the
   organization from it.
3. The `bkg_current_organization` cookie is a navigation preference. It never authorizes a
   catalogue read or write.
4. When no store exists yet (pre-store onboarding), the organization must be supplied
   explicitly and validated against the user's active memberships.
5. If an explicitly supplied organization and the Store's organization disagree, the request is
   **rejected (409)**. There is no silent switch.
6. Services receive a resolved **CatalogueContext**
   `{ actorId, organizationId, organizationRole, storeId?, permissions }`
   built once per request by a single resolver. They do not resolve the organization themselves.

### 9.2 Current resolution paths and classification

The resolver is `requireCatalogueOrganization(actor, storeId?)`
(`server/catalogue/catalogue-access.ts:31–63`):
- With a `storeId`, it uses `resolveStoreAccess`, so the organization comes from the store.
- Without one, it uses `requireOrganizationContext`
  (`server/tenancy/organization-context.ts:177–185`): the cookie `bkg_current_organization`
  (`lib/stores/organization-cookie.ts:2`), validated against active memberships (105–111), with a
  fallback to the oldest membership (141–154).

| Path | Org source | Classification |
|---|---|---|
| `listProducts` (`product-service.ts:83`) | Store | **Correct** |
| `createProduct` with `enableForStoreId` (`product-service.ts:148`, gate 155) | Store | **Correct** (UI always sends it: `useProductTableState.ts:176`) |
| `createProduct` without `enableForStoreId` | Cookie / oldest membership | **Requires redesign** — must require a store or an explicit organization |
| `updateProduct` (`product-service.ts:292`) | Cookie | **Incorrect** |
| `changeSkuCode` (`product-service.ts:396`) | Cookie | **Incorrect** |
| `applyProductLifecycle` (`product-service.ts:450`) | Cookie | **Incorrect** |
| `enableProductForStore` / `updateProductStoreConfiguration` / `getProductStoreConfiguration` (`store-config-service.ts:37, 118, 198`) | Store | **Correct** (redundant extra `canInStore` + `assertStoreOwnsCatalogueOrg` checks) |
| `listCategories` (`category-service.ts:34–41`) | Store if given; no caller passes one (`app/workspace/products/page.tsx:19`, `app/workspace/categories/page.tsx:9`) | **Incorrect** in practice |
| `createCategory` / `updateCategory` / `moveCategory` / `archiveCategory` (`category-service.ts:77, 145, 207, 280`) | Cookie | **Incorrect** |
| `importProductsFromCsv` (`product-import-service.ts:102–125`) | Store for the gate, **cookie** for category creation (87–90) and activation (248–253) within the same request | **Requires redesign** (mixed contexts) |
| `previewCatalogueImport` (`import-preview-service.ts:30`) | Cookie | **Incorrect** (gate only; no data read) |
| `exportProductsCsv` (`product-import-service.ts:297`) | Store (via `listProducts`) | **Correct** |
| `getProductHubDetail` (`product-hub-query.ts:211–216`) | Store | **Correct** |
| Mapping profiles (`mapping-profile-service.ts:38, 66, 115`) | No organization; store only | **Ambiguous** — correct for store scope; becomes incorrect under the §15 target |
| Onboarding `createFirstProductForOnboarding` (`server/onboarding/first-product.ts:99–114`) | Store, plus a cookie equality check → 409 | **Correct** (the 409 guard is the target pattern; it exists only to work around cookie-based `applyProductLifecycle`) |
| Workspace context `requireWorkspaceContext` (`server/tenancy/require-workspace-store.ts:39–103`) | Store cookie `bkg_current_store`; re-syncs the org cookie only in the single-store fallback (56–59) | **Ambiguous** — the two cookies can disagree |
| Pricing `setStoreSkuPrice` / `resolveSellingPrice` (`pricing-service.ts:76–167`) | Store | **Correct** |
| Orders / Purchasing / Transfers `assertSkuReady*` | Store | **Correct** |

**[FACT] Observable failure.** When the cookie organization differs from the current store's
organization:
- Import can create categories in the wrong organization, and then fail the row with "Category
  not found" (`product-import-service.ts:87–90` vs `product-service.ts:165–177`).
- Activation is left in draft with a "(left draft: …)" note (`product-import-service.ts:254–264`).
- Product edits return 404.

### 9.3 Database integrity [TARGET]

| Relationship | Current constraint | Missing | Target constraint | Migration implications | Blocking data (local DB) |
|---|---|---|---|---|---|
| PSC → Product, Store | `productId → Product(id)`, `storeId → Store(id)` | org consistency | Add `organizationId` to PSC; composite FKs `(productId, organizationId) → Product(id, organizationId)` and `(storeId, organizationId) → Store(id, organizationId)` | Requires `UNIQUE (id, organizationId)` on Store (absent today); backfill `organizationId` from Product; verify equality with Store's org before adding the FK | 0 mismatches (4 rows) |
| StoreSkuSellPrice → Store, SKU | `skuId → Sku(id)`, `storeId → Store(id)` | org consistency | Add `organizationId`; composite FKs to `Sku(id, organizationId)` (needs `UNIQUE (id, organizationId)` on Sku, absent today) and `Store(id, organizationId)` | Two new unique indexes; backfill | 0 mismatches (0 rows) |
| InventoryBalance, StockMovement → Warehouse, SKU | single-column FKs | org consistency | [OPEN] D-7: either denormalize `organizationId` onto Warehouse (composite FK to Store) and the balance/movement tables, or keep service-level enforcement | Large, high-write tables; Warehouse needs an org column and composite FK to Store first | 0 mismatches (3 + 3 rows) |
| SalesOrderLine, PurchaseOrderLine, StockTransferLine → SKU | single-column FKs | org consistency | [OPEN] D-7, same option set | Requires org on the parent documents, or a trigger | 0 mismatches (0 rows) |
| SalesOrder / PurchaseOrder → Warehouse | separate FKs to Store and Warehouse | warehouse ∈ store | Composite `(warehouseId, storeId) → Warehouse(id, storeId)` [TARGET, lower priority] | Needs `UNIQUE (id, storeId)` on Warehouse | 0 mismatches |
| Warehouse → SKU | none (no direct relationship) | — | Covered by the InventoryBalance row | — | — |
| CatalogueImportMappingProfile | `storeId → Store` | — | Becomes organization-owned (§15) | Backfill org from store; resolve name collisions across stores | 0 rows |

**[FACT]** Store deletion cascades to PSC, StoreSkuSellPrice, Warehouse and mapping profiles
(`ON DELETE CASCADE` on each `storeId` FK). It is effectively blocked by `RESTRICT` FKs from
InventoryBalance/StockMovement to Warehouse and from documents to Store.

---

## 10. SKU identity rules

### 10.1 Creation [FACT]

- Exactly one SKU is created with each Product, inside the same transaction
  (`product-service.ts:213–251`).
- If the user supplies a code, it is normalized (`trim().toUpperCase()`, `sku-normalize.ts:5–7`)
  and validated (`^[A-Z0-9._-]{1,64}$`, line 3).
- Otherwise a code is generated as `PRD-<SLUG>` with up to seven random-salt retries, then a
  timestamp suffix (`product-service.ts:55–81`, `sku-normalize.ts:16–27`).
- **[CONFLICT, minor]** Code allocation checks uniqueness outside the creation transaction
  (`product-service.ts:55–81`). A race is caught by the unique index and mapped to 409
  (277–279). This is acceptable, but it must stay mapped.

### 10.2 Uniqueness [FACT]

`UNIQUE (organizationId, code)` (`schema.prisma:444`). Codes are stored uppercase, so uniqueness
is effectively case-insensitive. Local DB: 0 codes violate the format.

### 10.3 Definition of "used" [TARGET]

A SKU is **used** when at least one of these rows references its `skuId`:

| Table | Why it counts |
|---|---|
| `StockMovement` | Physical history exists. Every balance change writes a movement (`apply-stock-change.ts`), so this also covers any non-zero `InventoryBalance`. |
| `SalesOrderLine` (any order status, including DRAFT and CANCELLED) | The code appeared on a business document. |
| `PurchaseOrderLine` (any status) | Same. `PurchaseReceiptLine` references `PurchaseOrderLine`, so it is covered. |
| `StockTransferLine` (any status) | Same. |

**Not "use":** `StoreSkuSellPrice`, PSC, or an `InventoryBalance` row with zero quantity and no
movement (a lock-created row; `reserve-stock.ts:33–47` inserts zero rows on demand). These are
configuration or technical rows.

**[TARGET] Rationale for counting DRAFT and CANCELLED lines.** A printed or shared draft or
cancelled document showing the old code would otherwise silently diverge from the system.

Local DB: 3 of 4 SKUs are used (via stock movements).

### 10.4 Immutability [TARGET]

```text
unused SKU → code may change (draft or active product; same status rule as today)
used SKU   → code immutable; change returns 409 "SKU code is locked because it has been used."
```

**[FACT]** Today the code may change in `draft` or `active` regardless of use
(`product-service.ts:410–422`). Downstream documents keep `skuId`, so they silently display the
new code. There is no history.

**[TARGET]** The usage check and the code update run in one transaction, with a lock on the SKU
row, so that a concurrent first movement cannot interleave.

**[TARGET]** Usage detection is exposed by each owning domain as an `isSkuReferenced(skuId)`
query contract (§18), aggregated by the Product service.

### 10.5 Aliases

Not part of this phase. A future "alternate identifiers" capability (old codes, barcodes,
supplier codes) would attach to the SKU and enable a controlled re-code. Recorded as P4.

---

## 11. Stockability and tracking

### 11.1 `type` is authoritative [TARGET]

| `type` | Meaning |
|---|---|
| `stocked` | Inventory-managed. Balances, movements, reservations and stock gates apply. |
| `non_stocked` | No inventory. Never has balances or movements. **May still be sellable and/or purchasable** (services, fees, consultations, charges). |

`isStockable` is removed as an independent concept. Until the column is dropped, it must equal
`type === "stocked"`.

**[FACT] Every current use of `isStockable` (non-test):**
- Schema and migration: `schema.prisma:407`; `20260909043100_catalogue_phase1/migration.sql:35`.
- Gate: `server/inventory/inventory-commands.ts:53, 80, 172, 211`.
- Sales/Purchasing/Transfer context loading: `server/orders/order-commands.ts:134, 162`;
  `server/purchasing/purchase-order-commands.ts:157, 185`;
  `server/inventory/transfer-commands.ts:161, 180`.
- Inventory: `inventory-import-service.ts:142` (selected, unused); `inventory-balance-queries.ts:168`
  (filter).
- Overview: `server/overview/overview-dashboard-query.ts:146` (filter).
- Catalogue: `server/catalogue/product-service.ts:36, 135, 222, 266, 328–335, 351, 376`;
  `product-hub-query.ts:38, 279`; `lib/validations/catalogue.ts:41, 57–66, 81, 92`.
- UI: `components/catalogue/product-types.ts:12`; `ProductHubView.tsx:250`;
  `app/workspace/{orders,purchasing,transfers}/page.tsx:43/45/37`.
- 11 test files (see the evidence appendix in §25).

**[FACT]** Local DB: 0 products with `type = stocked AND isStockable = false`.

**[CONFLICT] Edit bug.** Switching `non_stocked → stocked` leaves `isStockable = false`
(`product-service.ts:328`: `input.isStockable ?? existing.isStockable`). The product is then
excluded from inventory lists and blocked from all stock mutations
(`inventory-commands.ts:80–85`).

### 11.2 Non-stocked products and sales/purchasing

**[CONFLICT] — material.** Today a non-stocked product **cannot be sold or purchased at all**:
- `assertSkuReadyForSale` calls `assertMutationAllowed("sale")` (`order-commands.ts:158–165`).
- `assertSkuReadyForPurchase` calls `assertMutationAllowed("receipt")`
  (`purchase-order-commands.ts:181–187`).
- Both fail first on `productType === "non_stocked"` (`inventory-commands.ts:80–85`).

So `NON_STOCKED` currently implies non-sellable and non-purchasable.

**[TARGET]** For a sellable `non_stocked` SKU:
- confirm skips `assertOpeningExists` and `reserveQuantity`;
- fulfil skips `applyStockChange` and the reservation release.

The order still records lines and prices. This is a Sales-domain change.

**[OPEN] D-2:** May non-stocked products be **purchased** (service or expense purchases)? If so,
PO receipt must skip stock posting for non-stocked lines. The brief only establishes
sellability.

### 11.3 Changing type after operational history [TARGET]

| Change | Allowed when | Rationale |
|---|---|---|
| `stocked → non_stocked` | The SKU has **no StockMovement**, no InventoryBalance with non-zero on-hand or reserved, and appears on **no open** SO/PO/transfer | Prevents stranding stock and hiding history. Non-stocked products are filtered out of inventory views (`inventory-balance-queries.ts:168`). |
| `non_stocked → stocked` | The SKU appears on no open SO/PO (relevant once §11.2 is implemented) | Open non-stocked orders were confirmed without reservations; switching would make their fulfilment post unreserved stock movements. |

After a stocked SKU has movement history, it stays stocked. The business creates a new product
instead.
**[FACT]** No guard exists today (`product-service.ts:327–358`).

**[OPEN] D-3:** Should `stocked → non_stocked` be allowed for a SKU whose movements net to zero
(full history, but no stock and no open documents)? The rule above says no. The product owner
may prefer to allow it.

### 11.4 Tracking [TARGET]

**[FACT]**
- `TrackingPolicy` = `none | lot | serial` (`schema.prisma:56–60`), stored on Product (406).
- Inputs: `lib/validations/catalogue.ts:40, 80`; import (`lib/catalogue/import-mapping.ts:147–157`,
  `product-import-service.ts:209–223`); UI select (`ProductFormPanel.tsx:147–160`).
- Consumers are display only: `ProductListTable.tsx:182–184`, `ProductHubView.tsx:247`,
  `inventory-balance-queries.ts:181, 195, 207`.
- **No enforcement anywhere.** There are no lot or serial columns on `StockMovement`,
  `InventoryBalance` or any line, and no gate field (`inventory-commands.ts:49–55`).
- Local DB: all products are `none`.

**[TARGET]**
- `lot` and `serial` are not selectable in the UI, import, or API validation until Inventory
  supports them. The API rejects them with 400.
- The column is kept.

**Future requirements (not this phase):**

| Capability | Requirements |
|---|---|
| LOT | Lot entity per SKU (lot number, optional expiry and manufacture date); lot-level balances; every inbound movement creates or selects a lot; outbound movements pick lots (FEFO/FIFO policy); reservations by lot; transfers carry lots; expiry visibility. The *requirement* lives on Product; lot records live in Inventory. |
| SERIAL | Serial entity per unit; quantity-1 movements; serial captured at receipt and recorded at sale; uniqueness per SKU within the organization; transfers move specific serials. |
| Policy change | Allowed only at zero on-hand everywhere with no open documents. |

---

## 12. Store configuration

### 12.1 Model [FACT]

`ProductStoreConfiguration` (`schema.prisma:733–750`) has these fields:
- `productId`, `storeId`, unique `(productId, storeId)`;
- `enabled`, `salesEnabled`, `purchasingEnabled`, each defaulting to `true`;
- `reorderPoint` and `reorderQuantity`, both `Decimal?`.

### 12.2 Opt-in [TARGET, consistent with FACT]

- New products are **not** automatically available in every store.
- A product becomes available in a store only through an explicit PSC.
- The UI creates a PSC for the current store at creation (`enableForStoreId`,
  `product-service.ts:229–240`).
- A missing PSC means "not available in this store" for every operation.
- **[CONFLICT]** The sale and purchase pre-checks treat a missing PSC as passing
  `salesEnabled`/`purchasingEnabled` (`order-commands.ts:154`, `purchase-order-commands.ts:177`).
  The overall result is still a block (via the gate's `enabled === true`), but the rule must be
  explicit.

### 12.3 Field responsibilities

| Field | Meaning | Belongs at PSC? |
|---|---|---|
| `enabled` | The product is in this store's assortment. Master switch: when false, the product cannot be stocked up, sold, purchased or transferred in this store, and is hidden from the store's default product list (`product-service.ts:104–106`). | Yes |
| `salesEnabled` | It may be sold in this store. Effective only while `enabled`. | Yes |
| `purchasingEnabled` | It may be purchased for this store. Effective only while `enabled`. | Yes |
| `reorderPoint` | Low-stock threshold for planning. Only consumer: `onHand <= reorderPoint → "low"`, duplicated in 4 places (`inventory-balance-queries.ts:85–92`, `overview-dashboard-query.ts:24–31`, `product-hub-query.ts:20–27`, `product-inventory-summary.ts:84–90`). | **Yes for Phase 1.** Conceptually it is Inventory planning at **SKU × Store**; it moves when multiple SKUs arrive (§12.5). |
| `reorderQuantity` | Suggested reorder amount. Display only (`ProductHubView.tsx:295–299, 362–363`); no logic. | Same as `reorderPoint`. |

**[CONFLICT] Edit bug.** The edit panel always sends `reorderPoint: null` and
`reorderQuantity: null` unless retyped (`product-types.ts:76–77`; `useProductTableState.ts:276–283`;
`store-config-service.ts:174–179`), wiping saved values.

### 12.4 Capability responsibility matrix

```text
Effective operation in store S =
    product capability     (Product)
  ∧ store availability     (PSC.enabled)
  ∧ store capability       (PSC.salesEnabled / PSC.purchasingEnabled)
  ∧ lifecycle allows it    (§8.3, at commitment)
  ∧ physical rules         (warehouse active and in S, stock, stockable type)
```

| Flag | Scope | Question it answers | Checked at commitment today [FACT] |
|---|---|---|---|
| `Product.isSellable` | Organization | Is this item ever sold? | `order-commands.ts:143–145` (error code misnamed `SKU_NOT_STOCKABLE`) |
| `Product.isPurchasable` | Organization | Is this item ever bought? | `purchase-order-commands.ts:166–168`. Not at `orderPurchaseOrder`. |
| `PSC.enabled` | Store | Is it in this store's assortment? | Gate `inventory-commands.ts:88–121` |
| `PSC.salesEnabled` | Store | May this store sell it? | `order-commands.ts:154–156` |
| `PSC.purchasingEnabled` | Store | May this store buy it? | `purchase-order-commands.ts:177–179` |
| `Product.type` | Organization | Is it inventory-managed? | Gate `inventory-commands.ts:80–85` |

**[TARGET]** Transfers require `type = stocked`, `PSC.enabled` at **both** source and destination
store configurations, and a lifecycle allowing new transfers. Both warehouses are in the same
store (`transfer-commands.ts:101–106`), so this is one PSC.

### 12.5 What moves when variants arrive

| Field | Current home | Conceptual home with 1:N SKUs |
|---|---|---|
| reorderPoint, reorderQuantity | PSC (Product × Store) | SKU × Store (Inventory planning) |
| salesEnabled, purchasingEnabled | PSC | [OPEN, future] stay Product × Store, or move to SKU × Store per variant |
| SKU code | SKU | SKU |
| name, description, category, type, tracking, isSellable, isPurchasable, status | Product | Product (a variant may gain its own display name and attributes) |
| Barcode, UoM, dimensions, weight (future) | — | SKU |

**[FACT] Already SKU-level:** InventoryBalance, StockMovement, all document lines, and
StoreSkuSellPrice. No downstream redesign is required for 1:N; only `Sku @@unique([productId])`
(`schema.prisma:442`) and Product-level reads such as `product.sku` (singular) in the catalogue
code would change.

### 12.6 Archived products

**[TARGET]** PSC rows are kept for history. They are read-only and have no effect while the
product is archived. On restore to `inactive`, the PSC values come back unchanged.

---

## 13. Pricing boundary

**[FACT]**
- Price is owned by Pricing: `StoreSkuSellPrice` (`schema.prisma:716–730`;
  `docs/PRICING_PHASE1.md:15–23`).
- `setStoreSkuPrice` requires `pricing.write` and checks the organization only
  (`pricing-service.ts:115–167`). OPERATOR has `pricing.write`
  (`lib/tenancy/organization-permissions.ts:55`).
- Zero is a valid price (`lib/validations/pricing.ts`).
- The order line stores the charged `unitPrice`, always taken from the client
  (`order-commands.ts:265, 350`). The server never reads `StoreSkuSellPrice` when writing orders.
  The UI prefills it from `/api/pricing` (`components/orders/OrderWorkspace.tsx:97–123`) and
  defaults to `"0"` when there is no price.
- Confirmed-order prices are immutable: `updateDraftOrder` rejects non-DRAFT orders
  (`order-commands.ts:304–306`).

**[TARGET]**

| Question | Rule |
|---|---|
| Who owns price | Pricing (Store × SKU). Never Product or SKU. |
| Can a sellable product exist without a price | Yes. |
| When is price required | At **commitment** (`confirmOrder`). A DRAFT order may be created and edited without a store price. |
| What is "valid" | A `StoreSkuSellPrice` row exists for the order's store and the line's SKU, with `unitPrice ≥ 0`. Whether zero is valid is [OPEN] D-4. |
| Charged price | `SalesOrderLine.unitPrice`, a snapshot. Immutable after confirm. Changing the store price never rewrites lines ([FACT] `docs/PRICING_PHASE1.md:25`). |
| Lifecycle effect on price configuration | Price may be set in draft, active, inactive and discontinued; it is read-only when archived. |

**[CONFLICT] — material.**
- `docs/PRICING_PHASE1.md:50` ("Missing store price does not block draft sales") and
  `docs/ORDERS_PHASE1.md:28–30` ("missing price does not block sale; manual override allowed")
  explicitly allow sales with no store price.
- The target requires a price at confirm.
- **[OPEN] D-5:** When a store price exists, may the operator override the line price at
  confirm (today: yes, any value ≥ 0)? If yes, the "price required" rule only demands that a
  store price *exists*. If no, the server must take the price from `StoreSkuSellPrice`.

---

## 14. Category rules

**[FACT]**
- Organization-owned, with a composite parent FK (`schema.prisma:375–394`).
- Sibling uniqueness is case-insensitive and trimmed, includes archived siblings, and is
  checked in code only (`category-tree.ts:33–43`; `category-service.ts:98–108, 159–171, 238–248`).
- Cycles are prevented (`category-tree.ts:13–31`).
- `createCategory` blocks archived parents (`category-service.ts:89–95`).
- `updateCategory` blocks editing archived categories (155–157).
- `archiveCategory` blocks when **any** child exists, archived or not (296–302).
- `moveCategory` does **not** block archived parents and does not block moving an archived
  category (218–224).
- There is no restore and no delete.
- Products keep `categoryId` when their category is archived.
- Local DB: 1 category, no duplicates, no archived parents.

**[TARGET]**

| Rule | Target |
|---|---|
| Ownership | Category, its parent and every product assigned to it share one organization (DB composite FKs, already in place). |
| Sibling uniqueness | Case-insensitive, trimmed name, unique per `(organizationId, parentId)`, archived included. **Enforced by the database** (unique index on the normalized name with a null-safe parent). |
| Archived parent | Accepts no new children by create **or move**. |
| Moving | A category cannot move under itself or a descendant; archived categories cannot be moved. |
| Archive | Allowed when every child is archived or has been moved away. Archived children no longer block. |
| Restore | Allowed when the parent is active (or the category is top-level) and no active sibling has the same name. |
| Delete | Hard delete only if the category never had products or children. Otherwise archive. |
| Products in an archived category | Keep the assignment. Cannot be newly assigned to an archived category. Existing assignments must survive product edits. |
| Depth | No new limit in this phase. [FACT] unlimited today. |

**[CONFLICT / Verification required] Editing a product in an archived category.**
- The panel's category list contains only active categories
  (`app/workspace/products/page.tsx:19`).
- The draft carries the archived `categoryId` (`product-types.ts:65`), and the PATCH sends it
  (`useProductTableState.ts:212`).
- `updateProduct` rejects any archived category in the input with 400
  (`product-service.ts:313–325`).
- Result: the product cannot be edited until it is reassigned. Loss is not silent, but editing
  is blocked.
- **[TARGET]** Re-sending the product's *current* category must be accepted even if archived.
- Browser behaviour of the controlled `<select>` with a missing option still needs manual
  verification.

---

## 15. Import/export rules

### 15.1 Current lifecycle [FACT]

| Stage | Implementation |
|---|---|
| Upload | `.csv/.txt/.tsv/.xls/.xlsx/.xlsm/.xlsb`, max 5 MB (`lib/catalogue/spreadsheet.ts:4–13`, `server/catalogue/import-ingest.ts:63–79`); JSON body max 2,000,000 chars (`product-import-service.ts:25`). **[CONFLICT, minor]** `.tsv` goes to the comma-only parser (`lib/catalogue/csv.ts:6–33`). |
| Parse | SheetJS → CSV (`spreadsheet.ts:37–74`); custom CSV parser; header normalization (`csv.ts:72–78`). |
| Mapping | Heuristic (`lib/catalogue/import-mapping.ts:203–273`), then optional AI fills unmapped fields (`server/catalogue/mapping-ai.ts:36–38`), then optional saved profile. |
| Preview | Mapping validation only. No row validation (`import-preview-service.ts:26–99`). |
| Commit | Max 500 rows (`product-import-service.ts:22, 161–167`). A sequential loop, continuing on error (174–284). **No file-level transaction.** |
| Per row | (1) Resolve or create the category, **outside any transaction, via the cookie organization** (56–96). (2) `createProduct` runs product + SKU + PSC in one transaction (`product-service.ts:213–251`). (3) `applyProductLifecycle("activate")` runs **separately, via the cookie organization** (248–253). |
| Activation failure | Counted as **succeeded** with `ok: true` and a "(left draft: …)" suffix (254–264). The result UI lists only `ok: false` rows (`ProductImportResult.tsx:32–33`) and says "All N rows imported successfully". |
| Orphans | A category created for a row whose product then fails is not rolled back. |
| Defaults | UI: activate = true, createMissingCategories = true, enableForStore = true (`useProductImportFlow.ts:47–49`). Server: activate/createMissingCategories default to false (`product-import-service.ts:30, 32`). |
| Errors | Per-row results; the row number is "approximate" (175) and drifts when blank lines exist. A failed-rows CSV is built client-side (`useProductImportFlow.ts:244–264`) and excludes activation failures. |
| Profiles | `CatalogueImportMappingProfile` is scoped by **store** (`schema.prisma:753–765`, unique `(storeId, name)`). Routes check `canInStore catalog.write` only, with no organization-role check (`mapping-profile-service.ts:45, 73, 128`). DELETE has no UI caller. |
| Export | `GET /api/catalogue/products/export?storeId[&showAll=1]` → `listProducts` (store organization). Columns: name, sku, description, type, category, tracking_policy, sellable, purchasable (`product-import-service.ts:314–325`). No status. **[CONFLICT]** no CSV formula-injection protection (`csv.ts:50–55`). |
| Template | `GET /api/catalogue/products/import`: **no session check** (`app/api/catalogue/products/import/route.ts:102–111`). Static content. |

### 15.2 Target rules [TARGET]

1. **Placement.** Import/export is an application service that orchestrates domain commands.
   It contains no catalogue rules of its own.
2. **One tenant context per job,** resolved from the store (§9). Category creation, product
   creation, PSC creation and activation all use that context.
3. **Row atomicity.** Each row is all-or-nothing: category (if it must be created), product,
   SKU, PSC and activation (if requested) happen in **one transaction**. If any step fails, the
   row fails and nothing from that row persists.
4. **Success semantics.** A row is `succeeded` only if *every requested* operation succeeded. An
   activation failure is a row failure, with its reason, and appears in the failed-rows download.
5. **Category creation** happens only when `createMissingCategories` is true. It reuses the
   per-job cache.
6. **Preview validates rows,** using the same validation as commit (SKU format, duplicates
   within the file and against the organization, category existence, enum values), so commit
   failures are predictable.
7. **Whole-file atomicity is not required.** Per-row results remain the contract. [OPEN] D-8 if
   the product owner wants all-or-nothing.
8. **Mapping profiles become organization-scoped,** because the catalogue and its columns are
   organization-level. They need `catalog.write` through the organization context.
9. **Export** includes `status`, escapes formula-leading cells (`= + - @`, tab, CR), and is
   scoped explicitly (store-enabled or the whole organization).
10. **Template download** requires a session (low risk, consistency).
11. **Server defaults equal UI defaults,** stated explicitly in the request.

---

## 16. Product history/audit model

**[FACT]**
- No history, audit or event tables exist (database query: no `%audit%/%event%/%history%/%log%`
  tables).
- No audit or event code exists in `server/`.
- A platform permission `audit.read` is defined (`lib/tenancy/organization-permissions.ts:15`)
  with no backing store.
- Price changes are not recorded (`docs/PRICING_PHASE1.md:73–75`).
- The stock movement ledger (`StockMovement`) is the only append-only operational history.

**[TARGET] ProductHistoryEvent** (conceptual — no schema in this phase):

| Field | Content |
|---|---|
| id | Immutable |
| organizationId | Tenant (required) |
| productId | Required |
| skuId | When the event concerns the SKU |
| storeId | When the event concerns a PSC |
| eventType | See below |
| actorUserId | Who |
| occurredAt | When (server time) |
| before / after | Old and new values of the changed fields only |
| reason | Optional free text (required for archive and restore) |
| context | Source: `ui`, `import` (with job reference), `onboarding`, `api` |

Event types:
- `product.created`
- `product.lifecycle_changed` (from, to, action)
- `product.restored`
- `sku.code_changed` (before lock only)
- `product.sellability_changed`, `product.purchasability_changed`
- `product.type_changed`, `product.tracking_changed`
- `product.category_changed`
- `product.renamed`, `product.description_changed`
- `store_config.enabled_changed`, `store_config.sales_changed`, `store_config.purchasing_changed`
- `store_config.reorder_changed`

Rules:
- Append-only: no update or delete path.
- Written **in the same transaction** as the change (I21).
- One event per command. A multi-field edit produces one event with several fields in
  before/after.
- Visible on the Product Hub to users with `catalog.read`.
- Price history stays in Pricing (P4). Stock history stays in `StockMovement`.

**Integration with application audit.** No application audit infrastructure exists to integrate
with. Product history is a **domain** record: business-visible, per product, tenant-scoped. A
future platform audit log (security, all mutations, `audit.read`) is a separate concern. It
**may subscribe** to the same command outcomes, but neither replaces the other.

---

## 17. Product Hub architecture

**[FACT]** Page `app/workspace/products/[id]/page.tsx` → `getProductHubDetail`
(`server/catalogue/product-hub-query.ts`), with the organization taken from the store (216).

| Section | Owner | Current source (direct table access) | Permission today |
|---|---|---|---|
| Identity, SKU, flags, status | Product | `product.findFirst` (224–233) | store access only (no explicit `catalog.read`) |
| Store configurations | Product (PSC) | `productStoreConfiguration.findMany` (239–248) | `catalog.read` per store (252) |
| Current price | Pricing | `getCurrentStoreSkuPrice` → `storeSkuSellPrice.findUnique` (151; `pricing-service.ts:62–70`, which has no permission check of its own) | `pricing.read` / `pricing.write` (139–140) |
| Last receipt, open POs | Purchasing | `purchaseReceiptLine.findFirst` (175–186), `purchaseOrder.count` (187–193) | `purchasing.read` (165) |
| Warehouse stock | Inventory | `inventoryBalance.findMany` (319–330) — stored rows only | `stock.read` (299) |
| Movements | Inventory | `stockMovement.count/findMany` (362–374), paginated | `stock.read` (315) |

**[TARGET]**
- The Hub is a read/composition layer. It owns no data.
- Writes from the Hub call the owning domain's command: Product (identity, lifecycle, SKU),
  PSC, Pricing.
- Every non-product read goes through a domain query contract (§18):
  `Inventory.getSkuStockByStore`, `Inventory.listSkuMovements`, `Purchasing.getSkuPurchaseSignals`,
  `Pricing.getCurrentPrice`.
- The page requires `catalog.read` for the active store, explicitly.
- Stock sections use the canonical zero-stock rule (§17.1).

### 17.1 Zero-stock semantics

**[FACT] Current interpretations:**

| Consumer | Rule |
|---|---|
| Inventory list, locations view | Generates virtual rows (`id: null`) for every enabled stocked SKU × warehouse (`inventory-balance-queries.ts:248–283`); zero rows are hidden unless `includeZero` (256–261) |
| Inventory list, products view | Always `includeZero: true` (417–422) |
| Overview attention counts | **Stored rows only** (`overview-dashboard-query.ts:183–218, 315–320`) |
| Overview inventory table | Virtual rows included (304–313) — **disagrees with the attention counts on the same page** |
| Product Hub | Stored rows only, no PSC or stockable filter (`product-hub-query.ts:319–330`) |
| Overview attention links | Point to filters that the default `products` view ignores (`OverviewAttentionSection.tsx:55–58`; `lib/validations/inventory.ts:116`) |
| Storage | Zero rows appear when stock drains or when a lock inserts a row (`apply-stock-change.ts:81–95`, `reserve-stock.ts:33–47`). Local DB: 0 stored zero rows. |

**[TARGET] Canonical rule.** For a store, a SKU has a stock position in **every active
warehouse** of that store when `type = stocked` and its PSC has `enabled = true`, regardless of
product status. The position's on-hand is the stored balance if a row exists, otherwise **0**.
"Zero stock" means on-hand ≤ 0 for such a position. "Low" means on-hand > 0 and ≤ reorderPoint.
Every consumer (inventory views, overview counts, Hub, attention links) uses one shared
Inventory query that implements this rule. The four duplicated `stockStatus` functions collapse
into it.

**[OPEN] D-6:** Should non-active (inactive/discontinued) products count toward zero-stock
attention? Recommendation: exclude them from *attention* counts, but include them in inventory
lists.

---

## 18. Cross-domain contracts

These contracts are what the Product domain *offers* and *requires*. Names are conceptual.

### Product domain offers

| Contract | Returns | Used by |
|---|---|---|
| `getSkuCommitmentEligibility(ctx, skuId, storeId, operation)` where operation ∈ {sale, purchase, transfer, stock_in} | allowed, or a reason code (`PRODUCT_STATUS_BLOCKED`, `NOT_SELLABLE`, `NOT_PURCHASABLE`, `NOT_STOCKED`, `STORE_NOT_ENABLED`, `STORE_SALES_DISABLED`, `STORE_PURCHASING_DISABLED`) | Sales, Purchasing, Transfers, Inventory — **at commitment only** |
| `getSkuPhysicalProfile(ctx, skuId)` | `{ organizationId, type, trackingPolicy }` | Inventory physical gate at execution |
| `lockSkuForCommitment(tx, skuId)` | Row lock | All commitment commands and the lifecycle/archive transition |

### Product domain requires

| Domain | Contract | Purpose |
|---|---|---|
| Inventory | `getSkuStockTotals(orgId, skuId)` → on-hand, reserved | Archive precondition; type change guard |
| Inventory | `hasSkuMovements(skuId)` | SKU usage; type change guard |
| Sales | `countOpenSalesDocuments(skuId)` (DRAFT, CONFIRMED) and `isSkuOnAnySalesLine(skuId)` | Archive; SKU usage |
| Purchasing | `countOpenPurchaseDocuments(skuId)` (DRAFT, ORDERED, PARTIALLY_RECEIVED) and `isSkuOnAnyPurchaseLine(skuId)` | Archive; SKU usage |
| Transfers | `countOpenTransfers(skuId)` (DRAFT, IN_TRANSIT) and `isSkuOnAnyTransferLine(skuId)` | Archive; SKU usage |
| Pricing | `getCurrentPrice(storeId, skuId)` | Hub; sale commitment |

### Obligations on each domain

| Domain | Obligations |
|---|---|
| **Inventory** | Implement the split gate (§8.3). Reject movements for `non_stocked`. Never decrease on-hand below reserved. **[CONFLICT]** `applyStockChange` checks only `after < 0` (`apply-stock-change.ts:97–128`), so adjust-down can push on-hand below reserved. Expose the canonical zero-stock query (§17.1). |
| **Sales** | Call the eligibility check at create, update and **confirm**. Require a valid store price at confirm (§13). Don't re-check product at fulfil or cancel. Support non-stocked lines (§11.2). Fix the misnamed error code (`order-commands.ts:144`). |
| **Purchasing** | Call the eligibility check at create, update and **order** (currently missing at `orderPurchaseOrder`, 321–356). Don't re-check product status or PSC at receive. Keep the physical checks. |
| **Transfers** | Call the eligibility check at create, update and **ship**. Don't re-check at receive or cancel. |
| **Pricing** | Verify the same organization (exists). Reject writes for archived products. Pricing does not otherwise depend on lifecycle. |

All domains must read eligibility **inside** their transaction, after taking the SKU lock.
**[CONFLICT]** Today the reads go through the global client (§7.4).

---

## 19. Authorization model

### 19.1 Current model [FACT]

- Roles: `OWNER`, `ADMIN`, `OPERATOR` (`schema.prisma:94–98`).
- `catalog.read`: all three roles. `catalog.write`: OWNER and ADMIN only
  (`lib/tenancy/organization-permissions.ts:28–61`).
- Store access: OWNER and ADMIN see every store; OPERATOR needs a `StoreMember` row
  (`server/tenancy/store-access.ts:37–92`).
- `canInStore` special-cases `catalog.write` to the organization role (`store-access.ts:168–170`).
- `requireCatalogueWrite` is a role check (`catalogue-access.ts:65–72`).

### 19.2 Route audit

| Route | Session | Store access | Read/write permission | Status |
|---|---|---|---|---|
| `GET /api/catalogue/products` | yes | yes (store org) | no `catalog.read` | **Missing read check** (latent: every role has it). **Unused route.** |
| `POST /api/catalogue/products` | yes | when `enableForStoreId` | `requireCatalogueWrite` + `canInStore catalog.write` | **Duplicated** |
| `PATCH /products/[id]`, `/sku`, `POST /lifecycle` | yes | **no** (cookie org) | `requireCatalogueWrite` | **Inconsistent** — no store context |
| `GET /products/[id]/store-configs` | yes | yes | none | **Missing read check; unused route** |
| `POST/PATCH /products/[id]/store-configs` | yes | yes | write ×3 (`requireCatalogueWrite`, `canInStore`, `assertStoreOwnsCatalogueOrg`) | **Duplicated** |
| `POST /products/import` | yes | when store given | write | **Inconsistent** (mixed organization sources) |
| `GET /products/import` (template) | **no** | no | none | **Missing** (static file; low risk) |
| `POST /products/import/preview` | yes | **no** (cookie) | write | **Inconsistent** |
| `GET /products/export` | yes | yes | no `catalog.read` | **Missing read check** (latent) |
| `GET/POST /import-profiles`, `DELETE /import-profiles/[id]` | yes | yes | `canInStore catalog.write` only | **Inherited** (correct role effect); DELETE unused |
| `GET/POST /categories`, `PATCH /categories/[id]` | yes | **no** (cookie) | write for mutations; none for GET | **Inconsistent** |
| `POST /api/onboarding/products/[storeId]` | yes | yes | write + 409 guard | **Enforced** |
| `GET/PUT/DELETE /api/pricing` | yes | yes | `pricing.read/write` | **Enforced** |
| Page `/workspace/products` | workspace | yes | `canInStore catalog.write` for the write UI | **Enforced** (read is implicit) |
| Page `/workspace/products/[id]` (Hub) | workspace | yes | per-section permissions; no explicit `catalog.read` for the product | **Inherited** |
| Page `/workspace/categories` | workspace | yes | `canInStore catalog.write` for the write UI; list uses the cookie org | **Inconsistent** |

Unused code (no callers): `disableProductForStore` (`store-config-service.ts:102`);
`loadSkuInOrganization`, `loadStoreOrganizationId`, `assertWarehouseSkuSameOrganization`
(`catalogue-access.ts:118, 154, 165`).

### 19.3 Target [TARGET]

- Every catalogue request resolves a CatalogueContext from the store (§9).
- Reads require `catalog.read`. Writes require `catalog.write` (OWNER/ADMIN). Exactly one check
  each, performed by the context resolver or the service entry point, not repeated.
- Import, preview, profiles and export follow the same rules (write for import, preview and
  profiles; read for export).
- The template download requires a session.
- Hub sections keep their domain permissions, plus an explicit `catalog.read`.
- Unused routes and helpers are removed or covered by tests (P3).

---

## 20. Security and privacy requirements

### 20.1 AI mapping — current behaviour [FACT]

| Aspect | Evidence |
|---|---|
| Providers | `OPENROUTER_API_KEY` → `https://openrouter.ai/api/v1/chat/completions`, model `OPENROUTER_MODEL` or `openai/gpt-4o-mini`; otherwise `GROQ_API_KEY` → `https://api.groq.com/openai/v1/chat/completions`, model `GROQ_MODEL` or `llama-3.1-8b-instant` (`server/catalogue/mapping-ai.ts:91–119`) |
| Payload | System prompt plus JSON containing the canonical fields, **all headers**, and **up to 5 full raw data rows** (`buildPrompt`, `mapping-ai.ts:43–65`; caller passes `rows.slice(0, 5)`, `import-preview-service.ts:46`). No truncation, no redaction. |
| Extra headers | `HTTP-Referer: NEXT_PUBLIC_APP_URL`, `X-Title: BKG Stock catalogue import mapping` (OpenRouter only, `mapping-ai.ts:92–104`) |
| Default | **On.** Server: `opts.useAi !== false` (`mapping-ai.ts:127`). UI: `useState(true)` (`useProductImportFlow.ts:50`), with the toggle hidden under "More options" (`ProductImportUploadStep.tsx:65–88`). Re-runs when the sheet changes (`ProductImportExport.tsx:213–218`). |
| Org opt-in | None. The only gate is the presence of a server env key. |
| Timeout / errors | 12 s timeout (`mapping-ai.ts:165`). Any failure falls back to the heuristic with a note (168–174, 210–216). |
| Logging | None (no `console.*` in `server/catalogue`). |
| Local env | Keys are commented out in `.env.example:45–49`; actual deployment config was not inspected. |

### 20.2 Target [TARGET]

1. AI mapping is **disabled by default**, on the server and in the UI.
2. It is enabled only by explicit configuration. **[OPEN] D-9:** at deployment level only, or
   also per organization.
3. When enabled, **only headers and schema information** (canonical field list, header names)
   are sent. **No row values are sent automatically.**
4. The `sampleRows` parameter is removed from the provider payload. Local heuristics may still
   use sample rows.
5. The UI states that header names are sent to a third-party provider when AI suggestions are
   used.
6. Provider responses are validated against the canonical field list (already
   `parseAiColumns`). No payloads are logged.

### 20.3 Other security requirements [TARGET]

- Tenant resolution per §9; database integrity per §9.3.
- CSV export formula-injection escaping (§15.2).
- Template route requires a session.
- No cross-organization identifiers accepted from clients without an organization-scoped lookup.
  **[FACT]** The orders page SKU picker has no organization filter
  (`app/workspace/orders/page.tsx`, noted in the baseline audit); server-side checks
  (`order-commands.ts:125–142`) prevent misuse, but the picker must be organization-scoped.

---

## 21. Testing strategy

**[FACT] Existing coverage:** catalogue service tests (`server/catalogue/*.test.ts`: product-service,
store-config-service, product-hub-query, catalogue-isolation, catalogue-domain), inventory/order/
purchase/transfer command tests, and `*.postgres.test.ts` integration tests that skip without a
database. There are **no** catalogue API route tests, no UI tests and no end-to-end tests.

### 21.1 Unit

| Area | Cases |
|---|---|
| Lifecycle | Full 5×5 transition matrix (§7.2), including restore and no-return-to-draft; metadata-editable states |
| SKU normalization | trim/uppercase; regex boundaries (0, 1, 64, 65 chars; invalid characters); generator slug and salt; 64-char cap |
| SKU immutability | unused → allowed; each usage source (movement, SO line, PO line, transfer line; draft and cancelled) → locked; price/PSC-only → still unused |
| Product type rules | `isStockable` derived from type; change guards (§11.3); tracking rejected unless `none` |
| Category hierarchy | cycle detection (self, descendant, corrupt tree); sibling uniqueness (case, whitespace, archived); archived parent on create and move; archive with archived/active children; restore; delete eligibility |
| Organization resolution | store-derived org; cookie ignored for writes; mismatch → 409; no-store explicit organization validated against membership |
| Readiness rules | Eligibility matrix: lifecycle × capability × PSC (missing/enabled/sales/purchasing) × operation; commitment vs execution split |
| Archive preconditions | each blocking condition individually; all clear → allowed |
| Pricing at confirm | missing price → blocked; present → allowed; draft without price → allowed |
| Import result semantics | activation failure → row failure; row atomicity |

### 21.2 Database / integration (`*.postgres.test.ts`)

- Organization isolation: cross-organization PSC, price, balance and line inserts are rejected
  by the database once the constraints exist; rejected by services today.
- Composite FKs: Sku → Product, Product → Category, Category → parent, and the new PSC/price FKs.
- Store/product relationships: the PSC unique pair; store deletion behaviour.
- SKU usage detection against real rows.
- Archive preconditions against real open documents in each status.
- Concurrency: archive vs confirm on the same SKU serialize (exactly one wins).
- Category sibling-uniqueness database constraint.
- Backfill verification queries (§22) return zero violations.

### 21.3 API (every route)

For every route in §19.2:
- 401 without a session (except where the target allows it; none);
- 403 for OPERATOR on writes;
- 404 for another organization's resources;
- 409 on an organization mismatch;
- input validation 400s;
- the success shape.

Routes:
- products: GET, POST
- products/[id]: PATCH
- products/[id]/sku: PATCH
- products/[id]/lifecycle: POST (all actions, including restore)
- products/[id]/store-configs: GET, POST, PATCH
- products/import: POST, GET
- products/import/preview: POST (AI off by default; headers-only payload when on, asserted with
  a mocked fetch)
- products/export: GET (formula escaping, status column)
- import-profiles: GET, POST
- import-profiles/[id]: DELETE
- categories: GET, POST
- categories/[id]: PATCH (update, move, archive, restore)
- onboarding products: POST

### 21.4 End-to-end

1. Create a product (draft, SKU generated).
2. Configure the store (enable, sales, purchasing, reorder values persist after edit).
3. Price the SKU.
4. Sell: create draft → confirm (price required) → fulfil.
5. Purchase: create → order → receive.
6. Transfer: create → ship → receive.
7. Change lifecycle (active → inactive → active → discontinued).
8. Attempt invalid operations: new order on discontinued (blocked); fulfil an order confirmed
   before discontinuing (allowed); receive a PO ordered before deactivating (allowed).
9. Archive safely: blocked with stock or open documents; allowed after write-off and
   cancellation.
10. Restore archived → inactive.
11. Change the code of an unused SKU (allowed).
12. Attempt to change a used SKU's code (blocked, with a clear message).
13. Cross-organization access: a user of org A with org B's product id or store id (404/403),
    and a mismatched cookie (409, no write).
14. Import: success, partial failure, activation failure reported as failure, failed-rows
    download, AI off by default.
15. Product Hub: sections respect permissions; zero-stock display matches inventory.

---

## 22. Migration considerations

No migrations are created in this phase. Future migrations will need to do the following.

| # | Purpose | Steps | Pre-checks | Local DB status |
|---|---|---|---|---|
| M1 | Store composite key | Add `UNIQUE (id, organizationId)` on Store | none (id is already unique) | ready |
| M2 | Sku composite key | Add `UNIQUE (id, organizationId)` on Sku | none | ready |
| M3 | PSC organization integrity | Add `organizationId`; backfill from Product; verify it equals the Store's org; NOT NULL; composite FKs to Product and Store; index | mismatch query (§9.3) = 0 | 0 mismatches / 4 rows |
| M4 | Price organization integrity | Same as M3 for StoreSkuSellPrice (FK to Sku and Store) | mismatch query = 0 | 0 rows |
| M5 | Category sibling uniqueness | Unique index on `(organizationId, coalesce(parentId, ''), lower(trim(name)))` | duplicate query = 0 | 0 duplicates |
| M6 | Mapping profiles → organization | Add `organizationId`; backfill from store; resolve `(organizationId, name)` collisions (suffix with the store name); switch the unique key; decide whether to keep `storeId` as metadata | collision query | 0 rows |
| M7 | Product history | Create the append-only `ProductHistoryEvent` table (org, product, sku?, store?, type, actor, at, before, after, reason, context); indexes on `(organizationId, productId, occurredAt)` | — | — |
| M8 | Retire `isStockable` | Phase 1: enforce `isStockable = (type = 'stocked')` (backfill + CHECK). Phase 2: remove all reads (§11.1 list); drop the column. | `stocked AND NOT isStockable` = 0 | 0 |
| M9 | Tracking restriction | CHECK `trackingPolicy = 'none'` (optional; validation may be enough) | non-none count = 0 | 0 |
| M10 | Index cleanup | Reconcile drift: `Product_name_idx` exists in the DB but not in `schema.prisma` (421 declares only `(organizationId, name)`). Drop `Sku_code_idx` only after confirming that no query filters by `code` without `organizationId` (`Sku_organizationId_code_key` serves org-scoped lookups). Decide whether `Sku_productId_key` is still needed alongside `Sku_productId_organizationId_key` (it enforces the Phase 1 1:1 rule and is removed when 1:N arrives). | query plans | drift confirmed |
| M11 | (Optional, D-7) Inventory/line organization integrity | Add org to Warehouse (composite FK to Store), then to balances, movements and documents, or use triggers | mismatch queries = 0 | 0 mismatches |
| M12 | (Optional) Warehouse ∈ store on documents | `UNIQUE (id, storeId)` on Warehouse; composite FKs from SalesOrder/PurchaseOrder | mismatch = 0 | 0 |

Each migration must include its verification query and must fail fast if violations exist. It
must never silently reassign data between organizations. Run order: M1, M2 → M3, M4 → M5 → M8
phase 1 → the rest.

---

## 23. Open decisions

Only decisions that remain unresolved after this investigation.

| ID | Decision | Options | Recommendation | Why it is open |
|---|---|---|---|---|
| D-1 | Leftover stock of a **discontinued** product | (a) write-off only (consequence of blocking sales and transfers); (b) allow transfers; (c) allow sell-through | (a), as the brief implies | The brief blocks new sales; its business consequence (forced write-off) has not been confirmed |
| D-2 | Can **non-stocked** products be **purchased**? | yes (receipt posts no stock) / no | yes, symmetric with sales | The brief establishes only sellability |
| D-3 | `stocked → non_stocked` for a SKU with fully netted history | forbid / allow at zero with no open documents | forbid | Business preference vs history clarity |
| D-4 | Is a **zero** store price valid for committing a sale? | yes / no | yes (free items exist); must be explicit | Validation currently allows 0 |
| D-5 | Line price **override** at confirm when a store price exists | allowed (`orders.write`) / not allowed / allowed with a permission | allowed; "price required" means a store price must exist | Conflicts with `docs/ORDERS_PHASE1.md:28–30` |
| D-6 | Inactive/discontinued products in zero/low-stock **attention** counts | include / exclude | exclude from attention, include in lists | UX choice |
| D-7 | **Database-level organization integrity** for inventory and document lines | denormalized org + composite FKs / triggers / service-only | service-only now, revisit at scale | Cost on high-write tables vs risk |
| D-8 | **Whole-file atomic** import | per-row (target) / all-or-nothing option | per-row | Product-owner preference |
| D-9 | AI mapping enablement scope | deployment flag only / deployment flag + per-organization opt-in | deployment + per-organization opt-in | Privacy/contract posture |
| D-10 | Restored product's category was archived | block restore / restore with the category kept (marked archived) / require reassignment | keep it; the edit rule in §14 allows it | No current behaviour exists |

---

## 24. Implementation roadmap

### P0 — Security and data integrity

1. Single tenant resolver and CatalogueContext. Switch every cookie-based catalogue path
   (§9.2 "Incorrect" rows) to store-derived; add the 409 mismatch rule; remove the onboarding
   workaround once activation is store-derived.
2. Import uses one context per job (fixes wrong-organization category creation).
3. AI mapping off by default; headers-only payload (§20.2).
4. DB organization integrity for PSC and StoreSkuSellPrice (M1–M4).
5. SKU code immutability once used (§10).
6. Edit-panel data loss: stop wiping reorder values; fix `non_stocked → stocked` leaving
   `isStockable` false; stop silent skips behind "Product saved." (UI must report what was not
   saved).
7. CSV export formula escaping; session check on the template route.

### P1 — Lifecycle and business correctness

1. Split commitment vs physical gates (§8). Remove product and PSC checks from fulfil, PO
   receive and transfer receive. Add the gate to `orderPurchaseOrder`.
2. Archive preconditions with domain query contracts and SKU-level locking (§7.4, §18).
3. Restore transition `archived → inactive` (§7.2).
4. `type` authoritative; type change guards (§11.3); allow non-stocked sales (§11.2, D-2).
5. Tracking restricted to `none` in UI, API and import (§11.4).
6. Price required at confirm (§13, after D-4/D-5).
7. Missing PSC treated explicitly as unavailable in the sale/purchase pre-checks.
8. Inventory: prevent on-hand < reserved on decreases (§18).
9. Category rules: archived parent on move, archive with archived children, restore,
   restricted delete, database sibling uniqueness (M5), current-category re-send on product edit.
10. Import row atomicity and accurate success semantics; preview row validation; server/UI
    default alignment.

### P2 — Audit/history

1. `ProductHistoryEvent` (M7) written transactionally by every catalogue command.
2. Hub history section; required reason for archive and restore.

### P3 — Architecture cleanup

1. Hub reads through domain query contracts; canonical zero-stock query replacing the four
   `stockStatus` copies and the overview/hub stored-row counts (§17.1).
2. Authorization consolidation (one read/write check per request; explicit `catalog.read`).
3. Mapping profiles → organization (M6).
4. Retire `isStockable` (M8); index drift and redundancy cleanup (M10).
5. Remove unused routes/helpers or cover them; fix the misnamed `SKU_NOT_STOCKABLE` error for
   non-sellable; organization-scoped order SKU picker.
6. Replace `docs/CATALOGUE_PHASE1.md` / `INVENTORY_PHASE1.md` lifecycle matrix /
   `PRICING_PHASE1.md` / `ORDERS_PHASE1.md` statements that conflict with this specification.
7. API route tests and end-to-end suite (§21).

### P4 — Future capabilities

Multiple SKUs/variants (§12.5); alternate identifiers and SKU aliases (§10.5); barcodes; units
of measure; dimensions/weight; product media; supplier × SKU (supplier code, cost); price
history; lot/serial/expiry tracking (§11.4); optional database org integrity for inventory/lines
(M11, D-7).

---

## 25. Evidence appendix

**Read-only database queries (local, 2026-10-02):**
- Cross-organization mismatch counts for PSC, StoreSkuSellPrice, InventoryBalance, StockMovement,
  SalesOrderLine, PurchaseOrderLine, StockTransferLine: all **0**.
- SalesOrder/PurchaseOrder warehouse ∉ store: 0.
- Product flags: 4 × (active, stocked, isStockable, sellable, purchasable, tracking none).
- Used SKUs: 3 of 4.
- Invalid SKU codes: 0.
- Category sibling duplicates: 0.
- Archived parent with active child: 0.
- Products in archived categories: 0.
- Non-active products with stock: 0.
- Open SO/PO/transfers: 0.
- Reserved > on-hand: 0. Negative balances: 0. Stored zero rows: 0.
- Audit/history tables: none.
- Constraints as listed in §4.
- Indexes: `Product_name_idx` present (not in schema); `Sku_code_idx`, `Sku_productId_key`,
  `Sku_productId_organizationId_key` present.
- Applied migrations: 19, from `20260909031702_init` to `20260922200000_user_identity_oauth`.

**Test files referencing `isStockable`:**
- `server/inventory/inventory-commands.test.ts`
- `server/inventory/inventory-commands.integration.test.ts`
- `server/inventory/transfer-commands.test.ts`
- `server/inventory/inventory-import-service.test.ts`
- `server/orders/order-commands.test.ts`
- `server/purchasing/purchase-order-commands.test.ts`
- `server/onboarding/first-product.test.ts`
- `server/catalogue/product-hub-query.test.ts`
- `server/catalogue/product-service.test.ts`
- `server/catalogue/catalogue-isolation.test.ts`
- `server/catalogue/catalogue-domain.test.ts`
