# Setup Agent — Phase 3 (Catalogue, Pricing, Opening Stock)

**Status:** Implemented on top of Phase 1 (deterministic, no AI)

## Workflow stages

| Stage | Actions |
|-------|---------|
| `org_structure` | `create_store`, `assign_store_member` |
| `catalogue` | `import_products` (wraps `importProductsFromCsv`, ≤500 rows) |
| `pricing` | `set_store_sku_price` (wraps `setStoreSkuPrice`) |
| `opening_stock` | `record_opening_stock` (wraps `initializeOpeningStock`) |
| `completed` | Terminal — configuration complete |

Successful stage execution advances `workflowStage` and returns status to `COLLECTING_REQUIREMENTS` (except final → `COMPLETED`).

Skip is allowed for catalogue / pricing / opening_stock via `POST /api/setup-agent/sessions/:id/skip`.

## Safeguards

- CSV content stays in `requirementsJson`; proposal stores `csvSha256` only. Execute fails if the CSV changed after approval.
- Opening stock blocked for non-active products (activate-before-stock).
- Duplicate opening stock treated as idempotent success.
- EXECUTING locks older than 10 minutes are reclaimed before retry.
- Stage proposals supersede only same-stage drafts/approvals — prior stage action logs remain.

## Explicit non-goals (still)

AI mapping, WhatsApp, POS smoke test, billing upgrades, invite links.
