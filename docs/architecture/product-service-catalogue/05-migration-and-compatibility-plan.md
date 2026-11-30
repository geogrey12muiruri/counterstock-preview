# Migration and Compatibility Plan

**Status:** Historical migration sketch. **Superseded for sequencing** by `04-consolidated-…` §16 (Phase 4 DB contract before SERVICE writes). No migration has been executed. Implementation is **not** authorized by product decisions alone.

---

## 1. Compatibility goals

1. Existing product catalogue, inventory, and historical POS/counter sales remain readable.
2. Existing API clients that post `{ skuId, quantity }` continue during a transition window.
3. No silent reclassification of historical lines as “services”.
4. Rollback possible by feature-flag / stopping new writes without rewriting history.

---

## 2. Existing data inventory (VERIFIED)

| Data | Impact of Option C |
|------|--------------------|
| `Product` / `Sku` / barcodes / PSC / prices | Unchanged |
| `InventoryBalance` / `StockMovement` | Unchanged; still sku-only |
| `SalesOrder` | Additive: `warehouseId` becomes nullable (new rows); old rows keep warehouse |
| `SalesOrderLine` | Additive columns: `lineKind`, `serviceId` (nullable); existing rows backfilled as PRODUCT + existing skuId |
| Receipts / idempotency | Unchanged keys; new payload hash fields for services |
| Imports | Product import unchanged; optional later service import |
| Reports | Old aggregations remain valid as “all lines”; new filters optional |

---

## 3. Schema migration strategy (PROPOSED)

### Phase M1 — Additive, non-breaking

1. Create `Service`, optional `ServiceCategory`, `StoreServiceConfiguration`, `StoreServiceSellPrice`.
2. Add to `SalesOrderLine`:
   - `lineKind` with default `PRODUCT`
   - `serviceId` nullable FK
   - Make `skuId` nullable **only after** backfill + CHECK constraints ready
3. Backfill: `UPDATE SalesOrderLine SET lineKind = 'PRODUCT' WHERE skuId IS NOT NULL`.
4. Add CHECK:  
   `(lineKind = 'PRODUCT' AND skuId IS NOT NULL AND serviceId IS NULL) OR (lineKind = 'SERVICE' AND serviceId IS NOT NULL AND skuId IS NULL)`.
5. Adjust uniques: partial unique indexes for `(orderId, skuId)` and `(orderId, serviceId)`.
6. Make `SalesOrder.warehouseId` nullable; app enforces conditional requirement.

### Phase M2 — Application dual-read/write

- Checkout accepts legacy product-only payloads and new typed payloads.
- Readers (receipt, history, overview) tolerate both shapes (legacy = PRODUCT).

### Phase M3 — Enforce

- Require `kind` on new POS clients.
- Optionally hide or segregate `non_stocked` from “Services” UX.

**Do not** drop `ProductType.non_stocked` in the same release as Service launch.

---

## 4. Historical sales

| Question | Answer |
|----------|--------|
| Reclassify old SKU lines as services? | **No** by default — no evidence which `non_stocked` products are “true services” |
| Readable after migration? | Yes — PRODUCT lines with skuId |
| Receipt reprint | Continues via sku → product name join; service lines use service name |

Optional tenant-assisted backfill tool (future): map selected non_stocked products → Service and *stop selling* via old SKU — not automatic.

---

## 5. API coexistence

| Version | Behaviour |
|---------|-----------|
| Legacy | `lines: [{ skuId, quantity }]` → treated as PRODUCT |
| New | `lines: [{ kind, skuId\|serviceId, quantity }]` |
| Conflict | Reject payloads that mix ambiguous shapes without kind when serviceId present |

Document deprecation timeline after client apps upgraded.

---

## 6. `non_stocked` coexistence

Recommended policy:

- Leave existing non_stocked products as products.
- New beauty services created in Service catalogue.
- Import alias `service` → `non_stocked` should be **revisited** (currently `lib/catalogue/import-mapping.ts`) so imports do not accidentally create products when operators mean services.

---

## 7. Deployment ordering

1. Ship additive migration (M1) — nullable columns defaulted; no behaviour change.
2. Deploy API/UI behind flag `services_catalogue` (or equivalent).
3. Enable POS service search/checkout for pilot org/store.
4. Enable reporting filters.
5. Remove flag; keep legacy product-line payload until consumers updated.

### Rollback

- Disable feature flag → POS stops offering services; product checkout unchanged.
- Do not reverse-migrate Service rows into Products automatically.
- Additive columns remain; safe to leave.

Database rollback of nullable `skuId` only if no SERVICE lines exist — gate with precheck.

---

## 8. Risks

| Risk | Mitigation |
|------|------------|
| Checkout bugs deducting stock for services | Hard skip on `lineKind !== PRODUCT` + tests |
| Null warehouse breaking queries | Update all `warehouseId` assumptions; conditional selects |
| Overview top-products ignoring services or double-counting | Explicit product vs service series |
| Setup-agent creating “services” as products | Align agent stages after Service APIs exist |
| Partial unique index support | Confirm Postgres partial unique indexes in migration style used by repo |

---

## 9. Out of scope for migration

- Rewriting historical revenue into service buckets.
- Accounting/GL backfill.
- Deleting non_stocked enum values.
- Appointment/staff data (none to migrate).
