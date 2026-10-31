# POS Phase 2 — Quantity & retail units

**Status:** Implemented (small-shop retail foundation).  
**Resolves BD-4 direction:** integer-only is **not** sufficient; measured products use up to 4 decimal places.

## Decisions

| Topic | Decision |
|-------|----------|
| Storage | Existing `Decimal(18, 4)` on inventory and line quantities |
| Sell vs stock unit | **Aligned** — `Product.unitLabel` is display only; no pack/metre conversion |
| Modes | `Product.quantityMode`: `discrete` (whole units) or `measured` (≤4dp) |
| Brand | Optional `Product.brand` for catalogue |
| Math | Quantity arithmetic rounded to 4dp; money via existing 4dp helpers |
| Boundaries | Discrete/measured enforced at sale/receive/order entry; inventory engine accepts 4dp positives |

## Out of scope (unchanged)

Returns, split tender, STK, till sessions, barcode entities, pack conversions, cashier role split.
