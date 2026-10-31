# Pricing Phase 1 (Feature 3)

Current Store × SKU selling price — commercial configuration separate from
catalogue identity and from historical sales transactions.

## Ownership

```text
Global Product
      ↓
     SKU
      ↓
 Store A / Store B
      ↓
StoreSkuSellPrice  ← current selling price (storeId + skuId)
```

| Concern | Source of truth |
|---------|-----------------|
| Current / default sell price | `StoreSkuSellPrice` (`storeId` + `skuId`) |
| Price actually charged on a sale | `SalesOrderLine.unitPrice` (immutable transaction snapshot) |

**Do not** put current selling price on `Product` or `Sku`.

Changing a store’s current price **never** rewrites existing order lines
(draft, confirmed, or fulfilled).

## Money & currency

- Storage: `Decimal(18, 4)` — same as `SalesOrderLine.unitPrice`
- Validation: non-negative (zero allowed), at most 4 decimal places
- **Currency:** single implicit currency (same assumption as orders). No
  multi-currency fields in v1.

## Manual override

On draft sales orders, a resolved store price is a **default**, not a command.

```text
SKU selected → look up StoreSkuSellPrice
  → exists: prefill unitPrice
  → missing: keep manual workflow (user enters unitPrice)
User may override while the order is editable.
```

Manual draft override is authorized under existing **`orders.write`** (+
`canInStore`). It is a **commercial exception** to the configured default.
v1 does **not** record discounts or introduce an override permission.

Missing store price **does not block** draft sales.

## Clearing a price

`DELETE` removes the current `StoreSkuSellPrice` row. Result: no configured
default; sales fall back to manual `unitPrice`. Does not disable product/SKU,
inventory, or store enablement, and does not alter historical lines.

## Permissions

| Permission | admin | user | client | supplier |
|------------|:-----:|:----:|:------:|:--------:|
| `pricing.read` | ✓ | ✓ | | |
| `pricing.write` | ✓ | ✓ | | |

Always enforce with `canInStore` — active-store cookie is a lens, not auth.

## Mutation / audit actors

BKG Stock tracks `createdById` on **transactional** records (orders,
movements, transfers). Configuration tables such as
`ProductStoreConfiguration` use timestamps only.

`StoreSkuSellPrice` follows the configuration pattern: `createdAt` /
`updatedAt` only. **`updatedAt` is not price history** — it only marks when
the current row was last modified. Who changed a price is not recorded in v1.

## Domain

| Responsibility | Path |
|----------------|------|
| Resolve / set / clear | `server/pricing/pricing-service.ts` |
| Validation | `lib/validations/pricing.ts` |
| API | `GET` / `PUT` / `DELETE` `/api/pricing` |
| Product Hub composition | `getProductHubDetail` → `hub.pricing` |
| Order draft defaulting | `OrderWorkspace` prefills via `GET /api/pricing` |

## Explicitly deferred

- Price history / temporal pricing (`effectiveFrom` / `effectiveTo`)
- Scheduled prices, price lists, promotions
- Customer-specific / wholesale pricing
- Discount engine, tax engine
- Purchase / supplier / cost pricing
- Multi-currency accounting, POS, invoices

## Schema

```prisma
model StoreSkuSellPrice {
  id        String
  storeId   String
  skuId     String
  unitPrice Decimal @db.Decimal(18, 4)
  createdAt DateTime
  updatedAt DateTime
  @@unique([storeId, skuId])
}
```

## UI

- Product Hub (`/workspace/products/[id]`) — view / set / clear current
  active-store price
- Orders create panel — prefill from store price; manual edit remains

No `/workspace/pricing` surface in Feature 3.
