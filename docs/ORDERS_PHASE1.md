# Orders + Customers Phase 1

Sales ledger foundation: store-scoped **Customer** records and **Sales Orders**
that reserve then issue stock.

## Lifecycle

```
DRAFT → CONFIRMED → FULFILLED
  │         │
  └────→ CANCELLED ←──┘
```

| Status | Stock effect |
|--------|----------------|
| `DRAFT` | None |
| `CONFIRMED` | `quantityReserved += qty` per line (available = onHand − reserved) |
| `FULFILLED` | `SALE` movement `−qty`, then `quantityReserved −= qty` |
| `CANCELLED` (from draft) | Status only |
| `CANCELLED` (from confirmed) | `quantityReserved −= qty` |

No reverse of fulfilled sales (returns later). No partial fulfill.

## Locked product rules

- Customer optional (walk-in)
- One warehouse per order (header); all lines ship from that location
- Unit price on each line is the **transaction snapshot** (`SalesOrderLine.unitPrice`)
- Draft lines may **default** from `StoreSkuSellPrice` when configured; missing
  price does not block sale; manual override allowed under `orders.write`
- Out of scope: invoices, Stripe, POS barcode, returns, bookkeeping GL

See [`PRICING_PHASE1.md`](./PRICING_PHASE1.md).
## Schema

- `SalesOrderStatus`: `DRAFT` \| `CONFIRMED` \| `FULFILLED` \| `CANCELLED`
- `StockMovementType.SALE`
- `SalesOrder` / `SalesOrderLine` (unique `orderId` + `skuId`)
- Subtotal is computed from lines (not stored)

## Domain

| Area | Path |
|------|------|
| Reserve / release | `server/inventory/reserve-stock.ts` |
| Commands | `server/orders/order-commands.ts` |
| Queries | `server/orders/order-queries.ts` |
| Customers | `server/customers/customer-service.ts` |
| Validation | `lib/validations/order.ts`, `lib/validations/customer.ts` |

**Confirm** requires prior `OPENING_STOCK` for each line (same honesty rule as receive/adjust).

## Auth

- Customers + order reads/writes: `orders.read` / `orders.write` + `canInStore`
- Confirm / fulfill (and cancel of confirmed): also `stock.write` + `canInStore`

## API

| Method | Path |
|--------|------|
| GET/POST | `/api/customers` |
| PATCH | `/api/customers/[id]` |
| GET/POST | `/api/orders` |
| GET/PATCH | `/api/orders/[id]` |
| POST | `/api/orders/[id]/confirm` \| `fulfill` \| `cancel` |

## UI

- `/workspace/customers` — list / create / edit / archive
- `/workspace/orders` — list + create draft
- `/workspace/orders/[id]` — confirm / fulfill / cancel

## Smoke path

1. Customers → add buyer  
2. Orders → draft from Main with 1–2 lines + prices  
3. Confirm → Inventory **Available** drops, **Reserved** rises  
4. Fulfill → On hand drops; History shows `SALE`  
5. Second draft → Confirm → Cancel → reserved released  
