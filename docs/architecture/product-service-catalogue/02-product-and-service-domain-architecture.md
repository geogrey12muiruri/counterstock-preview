# Product and Service Domain Architecture

**Status:** Historical proposal. **Superseded for MVP scope and product decisions** by `04-consolidated-product-service-architecture-specification.md` and `09-product-owner-decision-brief.md`.  
**Does not describe shipped behaviour.** See `01-current-implementation-audit.md` for current-system facts. Implementation is **not** authorized by product decisions alone.

---

## 1. Design constraints (confirmed)

1. Physical products remain inventory-oriented.
2. Services are maintained and sold independently of the product catalogue.
3. No service→inventory coupling (no recipes, consumables BOM, auto stock deduction, availability gating by products).
4. Shared POS checkout is acceptable if domain behaviours stay distinct.
5. Out of scope: appointments, staff scheduling, commissions, packages/subscriptions, tax/GL, salon room management.

---

## 2. Domain responsibilities

### 2.1 Product catalogue

Owns:

- Physical merchandise identity and descriptive data (name, description, brand, category, unit, quantity mode, barcodes).
- Product lifecycle (draft → active → …).
- Inventory eligibility (`stocked` behaviour) and store assortment (PSC).
- Product sellability / purchasability flags.
- Product-specific operational rules (SKU lock, tracking policy, open-work guards).

Does **not** own:

- Service records or service pricing.
- Service categories as a substitute for product categories (may share UI patterns, not records).

### 2.2 Service catalogue (new)

Owns:

- Non-physical service identity (name, code/identifier, description).
- Service categorization (service-specific category tree or flat list).
- Service selling price (org default and/or store override — see data model doc).
- Service lifecycle (at minimum active/inactive; align with existing status vocabulary only if it does not import inventory semantics).
- Optional duration — **only if** product owners approve; not required by confirmed client constraints.

Does **not** own:

- Stock quantities, warehouses, inventory balances, movements, valuation.
- Product SKUs, barcodes, or product FKs.
- Consumable recipes or automatic product lines.

### 2.3 POS and sales

Owns:

- Discovering sellable products **and** services for a store.
- Cart lines that retain correct line identity (`product/sku` vs `service`).
- Per-type validation (stock + price for products; price + active for services).
- Mixed checkout, payment, receipt, idempotency.
- Persisting mixed sales on a single `SalesOrder` (recommended) without erasing type distinction.

Does **not** own:

- Catalogue master data CRUD (delegates to product/service domains).
- Inventory mutation rules (delegates to inventory for product lines only).

### 2.4 Inventory

Owns:

- Physical product quantities, reservations, movements, transfers, opening stock.
- Valuation inputs when/if added later (product-only).

**Hard boundary:** Service lines never call reserve/consume, never require balances, never appear in inventory lists or transfer lines.

---

## 3. Separation diagram

```text
┌─────────────────────┐     ┌─────────────────────┐
│  Product catalogue  │     │  Service catalogue  │
│  Product → Sku      │     │  Service (+ code)   │
│  PSC, barcodes      │     │  Service category   │
│  StoreSkuSellPrice  │     │  Store service price│
└─────────┬───────────┘     └──────────┬──────────┘
          │                            │
          │    ┌───────────────────────┤
          │    │                       │
          ▼    ▼                       ▼
     ┌────────────────────────────────────────┐
     │         POS / SalesOrder               │
     │  lines: PRODUCT(sku) | SERVICE(id)     │
     │  payment + receipt (shared)             │
     └──────────────────┬─────────────────────┘
                        │
            only PRODUCT stocked lines
                        ▼
              ┌──────────────────┐
              │    Inventory     │
              │ balances/moves   │
              └──────────────────┘
```

No edge from Service → Inventory or Service → Product.

---

## 4. Relationship to existing `non_stocked`

| Approach | Role going forward |
|----------|--------------------|
| Keep `ProductType.non_stocked` | Remains valid for **non-inventory merchandise-like charges that are still products** (e.g. digital goods, org-specific fees already modelled as products), unless product owners decide to deprecate |
| New Service entity | Beauty/client **services** — hair, facial, consultation, etc. |
| Do **not** redefine `non_stocked` as the long-term service catalogue | Fails “no Product/SKU/warehouse” constraints |

Migration of existing `non_stocked` rows into Service is **opt-in and evidence-driven** (see migration plan). Do not auto-reclassify without tenant confirmation.

---

## 5. POS relationship (summary)

| Behaviour | Product (stocked) | Service |
|-----------|-------------------|---------|
| Selling price | Yes (StoreSkuSellPrice) | Yes (service price store) |
| In POS search/cart | Yes | Yes |
| Same receipt | Yes | Yes |
| Inventory qty / movements | Yes | No |
| Warehouse required for line validation | Yes (fulfilment warehouse) | No |
| Stock deduction on sale | Yes | No |
| Inventory COGS | N/A today; future product-only | No automatic inventory COGS |
| Independent sale | Yes | Yes |

Full checkout scenarios: `04-pos-mixed-sale-specification.md`.

---

## 6. Inventory boundaries (normative)

**Allowed**

- Product line → availability check → reserve/consume → `StockMovementType.SALE`.
- Service line → price/active/auth checks only.

**Forbidden**

- Service FK to Product for “consumes”.
- Auto-adding product lines when a service is sold.
- Blocking service sale because a product is out of stock.
- Creating `InventoryBalance` rows for services.
- Transfer/adjust APIs accepting service identifiers.

Consumables are sold as ordinary product lines on the same ticket when the cashier chooses them.

---

## 7. Tenancy and authorization

Services must use the same org/store isolation strength as products:

- Org ownership on service master data.
- Store enablement and/or store pricing scoped to the acting store.
- Write permissions equivalent in strength to `catalog.write` (either extend catalogue permissions with explicit service verbs, or add `services.read` / `services.write` granted on the same OWNER/ADMIN matrix — see API proposal).
- POS sale of services requires `pos.checkout` (existing).
- Cross-tenant service IDs rejected server-side (same pattern as SKU checks).

Do not introduce a weaker path for service CRUD or checkout.

---

## 8. Explicit non-goals

- Service packages, memberships, subscriptions.
- Therapist assignment, duration-driven scheduling, rooms.
- Service BOM / retail product kits.
- General ledger, tax engines, eTIMS.
- Replacing the product catalogue or collapsing both into a single undifferentiated “item” UX without type-safe backends.
