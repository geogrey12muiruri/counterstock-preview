# POS Mixed-Sale Specification

**Status:** Historical POS scenario proposal. **Superseded for approved MVP rules** by `04-consolidated-…` (warehouse, cart consolidate, snapshots, POS-first). Not shipped.  
**Current POS facts:** `01-current-implementation-audit.md` §4. Implementation is **not** authorized by product decisions alone.

---

## 1. Goals

- Sell products only, services only, or both on one ticket.
- Preserve server-side price authority and checkout idempotency.
- Run inventory validation/deduction **only** for stocked product lines.
- Keep receipt/payment shared without erasing line identity.

---

## 2. Line-item identity

| Kind | Cart identity | Checkout identity | Persisted |
|------|---------------|-------------------|-----------|
| Product | `kind=PRODUCT`, `skuId` | same | `SalesOrderLine` with `skuId`, `lineKind=PRODUCT` |
| Service | `kind=SERVICE`, `serviceId` | same | `SalesOrderLine` with `serviceId`, `lineKind=SERVICE` |

Display fields (name, code, unit price preview) are UX-only; charge uses server price.

**Must not** encode services as synthetic SKUs or reuse product IDs.

---

## 3. Discovery

### Products

Existing till search (`/api/pos/products`) remains SKU-centric: active, sellable, store sales-enabled; stocked shows availability; non_stocked products (if still exposed) show `available: null`.

### Services

New discovery returns active, store-enabled services with store unit price. No warehouse availability field.

### UX

Till may use tabs, segmented search, or a unified list with clear kind badges. Spec does not mandate visual design; it requires that operators can add either kind without creating a product.

---

## 4. Scenario matrix

### 4.1 Product-only sale

1. Operator adds one or more PRODUCT lines.
2. Warehouse resolved (default/store warehouse) — required.
3. Server: prices from `StoreSkuSellPrice`; commitment; for stocked SKUs opening + reserve + consume SALE.
4. Order FULFILLED, channel POS, receipt allocated.
5. Receipt lists product lines only.

### 4.2 Service-only sale

1. Operator adds SERVICE lines only — **no product required**.
2. Warehouse **not required**; `warehouseId` null allowed.
3. Server: service price + active/enabled checks only; **zero** inventory calls.
4. Same payment settlement as today (cash tender / card / mobile money).
5. Receipt lists service lines (name, code, qty, price). Kind may be shown; not required for MVP if codes/names are unambiguous — reporting still has `lineKind`.

### 4.3 Mixed product + service sale

1. Cart contains both kinds.
2. Warehouse required because product lines exist.
3. Validation is **per line**:
   - PRODUCT stocked: stock + price + commitment.
   - PRODUCT non_stocked (legacy): price + commitment; no stock.
   - SERVICE: price + eligibility; no stock.
4. Single payment covers grand total of all lines − discount.
5. Single receipt; inventory movements reference the sales order only for stocked product qty.

Independent validation means a service line never fails because a cleanser is out of stock; conversely, an out-of-stock product does not block unrelated service lines on a **retry after removing/fixing the product line**. Within one checkout request, any line failure fails the transaction atomically (preserve current all-or-nothing `$transaction` behaviour).

### 4.4 Product with insufficient stock

- UX: block or cap qty for stocked products (current Till behaviour).
- Server: `reserveQuantity` fails → checkout error; **no** partial stock write; services in the same payload are not partially committed (transaction rollback).

### 4.5 Service with no associated product

- Allowed. Service catalogue entry stands alone. No hidden product create.

### 4.6 Product sold with no service

- Unchanged from current product checkout.

### 4.7 Service sold with no product

- Same as §4.2.

---

## 5. Pricing and validation

| Rule | Detail |
|------|--------|
| Authority | Server resolves unit prices; client prices ignored |
| Product source | `StoreSkuSellPrice` |
| Service source | `StoreServiceSellPrice` (proposed) |
| Missing price | Reject line / checkout (`PRICE_REQUIRED`) |
| Discount | Existing POS discount policy applies to order total |
| Quantity | Products: existing discrete/measured rules. Services: integer qty ≥ 1 unless measured services approved later |

---

## 6. Inventory behaviour

```text
for each line in deterministic lock order:
  if PRODUCT and product.type == stocked:
    assertOpeningExists → reserve → consume SALE
  else:
    continue  // service OR non_stocked product
```

Normative guarantees:

- Service sale does not create `StockMovement`.
- Service sale does not require `InventoryBalance`.
- Service sale does not require warehouse.
- Service sale does not depend on any product’s availability.
- Product sale does not require any service.

---

## 7. Payment, receipt, history

- Payment methods and tender rules remain as in `pos-checkout.ts` `settlePayment`.
- Receipt number allocation remains store-scoped.
- Receipt lines should carry enough to reprint: name, code, qty, unit price, line extension; include `kind` when available for clarity.
- History/by-receipt APIs return both line kinds.
- Idempotency: unchanged mechanism; payload hash includes service lines.

---

## 8. Counter orders (compatibility note)

Counter channel (`COUNTER_ORDER`) today also uses SKU lines. Phase alignment:

- Prefer implementing typed lines once at the `SalesOrderLine` layer so counter and POS share persistence.
- Counter UI may lag POS; roadmap should not leave POS writing a shape counter cannot read.

Returns/voids remain out of scope (current POS also lacks them).

---

## 9. Explicit exclusions

- Auto-adding consumables when a service is selected.
- Checking product stock before allowing a service.
- Requiring customer, staff, appointment, or duration to sell a service (unless later approved).
- Appointment booking UI.
