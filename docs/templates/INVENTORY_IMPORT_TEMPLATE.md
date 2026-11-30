# Inventory stock import — spreadsheet contract

CounterStock Phase 1 import accepts **only** these columns. Extra columns are ignored unless mapped; product name, barcode value, cost, UOM, and category are **not** imported here.

## Canonical headers (use exactly)

```text
warehouse,sku,quantity,notes,mode
```

| Column | Required | Rules |
|--------|----------|--------|
| `warehouse` | Yes | Must match an **active** warehouse **name or code** in the current store (case-insensitive). Default onboarding name: `Main warehouse`. |
| `sku` | Yes | Must match an existing catalogue **SKU code** (case-insensitive), product **active**, and **enabled** for this store. |
| `quantity` | Yes | Positive **whole number** only (`1`, `50`, `240`). No decimals, no zero, no negatives. |
| `notes` | No | Free text on the stock movement (audit / count reference). |
| `mode` | No | `opening` (default) or `receipt`. Aliases: `open`, `receive`. |

## Mode semantics (mature ops)

| Mode | When to use | Constraint |
|------|-------------|------------|
| `opening` | First-time on-hand for that warehouse × SKU (go-live / stocktake seed) | At most **one** opening ever per warehouse × SKU. Re-import as opening → error. |
| `receipt` | Additional inbound after opening exists | Fails if opening was never recorded for that pair. |

**One file = one job.** Do not put both `opening` and `receipt` for the same warehouse × SKU in the same file (duplicate key rejected). Run go-live openings first, then a separate receipt batch.

## Hard limits

- Max **500** data rows per import.
- Duplicate `warehouse` + `sku` in the same file → commit rejected.
- Empty rows skipped; partial missing fields → warning / skipped.

## Files in this folder

| File | Purpose |
|------|---------|
| [`inventory-import-template.csv`](./inventory-import-template.csv) | Go-live **opening** batch (multi-warehouse mature shape) |
| [`inventory-import-receipt-batch.csv`](./inventory-import-receipt-batch.csv) | Follow-on **receipt** batch (after openings exist) |

Replace every `SKU-…` with real SKU codes from **Products**, and every warehouse name with names/codes from **Warehouses** for your store.

App download (same headers): `GET /api/inventory/import` or **Import stock → template** on Inventory.

## Prompt for another model (generate a full file)

```text
Generate a CSV for CounterStock inventory import with EXACT header:
warehouse,sku,quantity,notes,mode

Rules:
- Only those 5 columns; no product name, barcode, cost, or UOM columns.
- quantity = positive integers only.
- mode = opening OR receipt.
- No duplicate warehouse+sku pairs in the file.
- Max 500 rows.
- warehouse values must be plausible names like "Main warehouse", "East Depot", "Cold Store".
- sku values must look like stable catalogue codes (e.g. SKU-COFFEE-BEANS-1KG), not product titles.
- For a go-live file: ALL rows mode=opening; notes like "FY26 go-live count — <warehouse>".
- For a replenishment file: ALL rows mode=receipt; notes like "PO-#### supplier receipt".
- Do not mix opening and receipt for the same warehouse+sku in one file.

Output raw CSV only, no markdown fences.
```
