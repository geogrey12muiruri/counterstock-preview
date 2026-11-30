# Testing and Acceptance Criteria

**Status:** Specification for future implementation (still valid as a test matrix). Align acceptance gates with reconciled `04-…` / approved decisions in `09-…`. Implementation is **not** authorized by product decisions alone.  
**Coverage labels:** **Present** (exists for current product/`non_stocked` behaviour) · **Absent** (needed for Service entity) · **Partial**.

---

## 1. Existing coverage snapshot (VERIFIED)

| Area | Representative tests | Notes |
|------|----------------------|-------|
| Catalogue type / isStockable | `catalogue-domain.test.ts`, `product-service.test.ts` | Includes “Service fee” as non_stocked **product** |
| Commitment D-2 | `commitment-eligibility.postgres.test.ts` | non_stocked sale/purchase without inventory |
| Lifecycle / type change | `product-lifecycle.postgres.test.ts`, `product-open-work.test.ts` | |
| Inventory physical gate | `inventory-commands.test.ts`, integration tests | Blocks non_stocked movements |
| Orders confirm/fulfil | `order-commands.test.ts` | Skips reserve/movement for non_stocked |
| POS search | `pos-product-search.test.ts` | SVC-1 / Install non_stocked omits available |
| POS checkout / idempotency | `pos-checkout.test.ts`, `pos-checkout.idempotency.postgres.test.ts` | Product SKU path |
| Pricing | `pricing-service.test.ts`, order pricing integration | SKU prices |
| Overview | `overview-dashboard-query.test.ts` | No type split |
| Tenancy | `catalogue-isolation.test.ts`, org integrity tests | |

**Gap:** No tests for an independent Service model, service-only checkout without warehouse, or reporting by service vs product.

---

## 2. Test matrix

### 2.1 Catalogue

| Scenario | Current | Required for Service launch |
|----------|---------|------------------------------|
| Create a product | Present | Keep |
| Create a service **without** creating a product | Absent | Unit + API + postgres |
| Edit product details without affecting services | N/A | Isolation test |
| Edit service without affecting products | Absent | Isolation test |
| Deactivate service without affecting products | Absent | Lifecycle test |
| Deactivate product without affecting services | Present (products only) | Cross-domain regression |
| Service cannot be stock-adjusted | Partial via non_stocked | Assert inventory APIs reject serviceId |

### 2.2 POS

| Scenario | Current | Required |
|----------|---------|----------|
| Sell product independently | Present | Keep |
| Sell service independently | Partial (as non_stocked SKU) | Service entity path; **no skuId** |
| Mixed checkout | Partial (stocked + non_stocked SKUs) | PRODUCT + SERVICE kinds |
| Receipt shows both types | Partial (names only) | Include kind or unambiguous codes |
| Reject invalid/unauthorized refs | Present for SKU | Mirror for serviceId + cross-tenant |
| Server-side prices | Present for SKU | Service price table |
| Idempotency preserved | Present | Hash includes service lines; replay safe |

### 2.3 Inventory isolation

| Scenario | Current | Required |
|----------|---------|----------|
| Product sale deducts stock | Present | Keep |
| Service sale does not deduct stock | Partial (non_stocked) | Assert zero movements for SERVICE lines |
| Service sale no stock movements | Partial | Explicit |
| Service sale no warehouse required | **Fails today** (header requires warehouse) | New acceptance |
| Service sale no inventory balance | Partial | Explicit |
| Service sale independent of product availability | Partial | Mixed cart: in-stock service + OOS product fails only on product; service-only succeeds |
| Product sale without service | Present | Keep |

### 2.4 Reporting

| Scenario | Current | Required |
|----------|---------|----------|
| Identify product sales | Implicit (all SKU) | Filter `lineKind=PRODUCT` |
| Identify service sales | Absent | Filter `lineKind=SERVICE` |
| Combined totals correct | Present (order total) | Keep |
| Historical sales reportable | Present | Backfilled PRODUCT lines remain in product reports |

### 2.5 Security and tenancy

| Scenario | Current | Required |
|----------|---------|----------|
| Organization isolation | Present (catalogue) | Service CRUD + sale |
| Store isolation | Present | Store config/price for services |
| Role-based access | Present (`catalog.*`, `pos.checkout`) | Service write parity with agreed permissions |
| Unauthorized catalogue access | Present | Service routes |
| Cross-tenant reference rejection | Present for SKU | serviceId from other org |

---

## 3. Acceptance criteria (implementation gate)

### A. Domain

- [ ] Service record creatable with org scope and **no** Product/Sku row.
- [ ] Service has no inventory balance requirement.
- [ ] No schema relationship from Service to Product for consumables.
- [ ] Product CRUD unchanged for stocked goods.

### B. POS

- [ ] Service-only checkout succeeds with null warehouse.
- [ ] Mixed checkout charges one payment and one receipt.
- [ ] Stocked product lines still reserve/consume; service lines never call inventory.
- [ ] Client-supplied prices ignored for both kinds.
- [ ] Idempotent replay returns same order for identical typed payload.

### C. Inventory

- [ ] After service-only sale: movement count for that order = 0.
- [ ] After mixed sale: movements only for stocked skuIds on the order.
- [ ] Inventory adjust/transfer endpoints reject service identifiers.

### D. Reporting

- [ ] API or query can return service sales totals separately from product sales for a store/day.
- [ ] Pre-migration orders still appear in product/historical views.

### E. Security

- [ ] OPERATOR cannot write services if matrix denies write (match catalog.write policy unless explicitly changed).
- [ ] Cross-org serviceId on checkout → rejection.
- [ ] No new permission path weaker than existing catalogue/POS gates.

### F. Compatibility

- [ ] Legacy `{ skuId, quantity }` checkout still works while dual-support window is open.
- [ ] Existing receipt reprint for historical POS sales still works.

---

## 4. Recommended new test files (illustrative)

- `server/services/service-service.test.ts` (+ postgres isolation)
- `server/pos/pos-service-search.test.ts`
- `server/pos/pos-checkout.services.test.ts` (service-only, mixed, warehouse null, no movements)
- `server/overview/overview-dashboard-query.services.test.ts`
- Extend `pos-checkout.idempotency.postgres.test.ts` with service lines

Prefer postgres integration tests for transaction + inventory isolation (match existing D-2 style).
