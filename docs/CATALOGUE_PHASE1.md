# Catalogue Phase 1

Global product catalogue (no `Product.storeId`). Stores enable items via `ProductStoreConfiguration`.

**Status:** Implemented. Approved conditions (2026-09-09):

1. Operators with `catalog.write` may mutate the **shared global** catalogue; store scope applies to **ProductStoreConfiguration** only.
2. `reorderPoint` / `reorderQuantity` are **planning hints**, not inventory balances — migrate to Alerts/Inventory later.
3. Phase 1 is CORE ONLY (no Inventory, POS, Variants, barcodes, UOM engine).
   Pricing lives in Feature 3 (`StoreSkuSellPrice`) — see [`PRICING_PHASE1.md`](./PRICING_PHASE1.md).
4. Inventory and future packages hang off stable **`Sku.id`**.
5. SKU **code** may change while product is draft/active; tighten when Inventory references exist.

## Entities

| Entity | Role |
|--------|------|
| `Product` | Commercial definition + lifecycle + tracking **policy** |
| `Sku` | First-class identity (1:1 with Product in Phase 1); stable `id` for Inventory |
| `Category` | Hierarchy via `parentId` |
| `ProductStoreConfiguration` | Per-store enablement + sales/purchasing + reorder **hints** |

**Inventory quantities are not in Catalogue.** No `sellingPrice` on Product.

## Auth

- Global create/update/lifecycle/categories: `catalog.write`
- Store configuration: `catalog.write` + `canInStore(storeId)`
- Operators may edit the shared global catalogue (single-tenant / 8-shop shared catalog model)

## Commands

`CreateProduct`, `UpdateProduct`, `ChangeSkuCode`, lifecycle actions, category CRUD/move/archive, enable/update store config.

## Import / export

- **Import:** `POST /api/catalogue/products/import` — JSON `{ csvText, mapping?, … }` **or** multipart `file` (`.csv` / `.xlsx` / `.xls`) + optional `sheetName`, `mapping` JSON string. Spreadsheet → first/selected sheet → CSV text → optional column map → `CreateProduct` per row. Max 500 rows / 5MB.
- **Preview / map:** `POST /api/catalogue/products/import/preview` — same JSON or multipart; returns headers, suggested mapping, normalized sample, `sheetNames` / `sheetName`, and `csvText` for the chosen sheet.
- **Mapping profiles:** `GET/POST /api/catalogue/import-profiles?storeId=` and `DELETE …/import-profiles/[id]` — save client format maps per store.
- **Template:** `GET /api/catalogue/products/import` (CSV template)
- **Export:** `GET /api/catalogue/products/export?storeId=&showAll=1` (CSV)
- **Canonical columns:** `name,sku,description,type,category,tracking_policy,sellable,purchasable`
- UI: Products — upload CSV/Excel → sheet picker → map → preview → import (+ save profile). After import: wizard collapses, list refreshes, search/status filter + pagination (10/25/50/100) for browsing.
- **AI mapping (optional):** set `GROQ_API_KEY` (free tier at console.groq.com) or `OPENROUTER_API_KEY` in `.env`, restart `npm run dev`. Without a key, rules-based aliases still run.

Opening-stock (quantities) belongs to **Inventory Phase 1** — see `docs/INVENTORY_PHASE1.md`.

Product detail composition (identity + store enablement + active-store stock/history): see [`PRODUCT_HUB.md`](./PRODUCT_HUB.md).
