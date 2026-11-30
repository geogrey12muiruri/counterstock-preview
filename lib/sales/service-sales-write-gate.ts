/**
 * Phase gate: SERVICE sales-line writes are disabled until Phases 3–4
 * (shared readers + nullable sku/warehouse + widened CHECK) are complete.
 *
 * Catalogue Service CRUD may proceed independently; this gate is for
 * SalesOrderLine.lineKind = SERVICE persistence only.
 */
export const SERVICE_SALES_LINE_WRITES_ENABLED = false;

export function assertServiceSalesLineWritesAllowed(): void {
  if (!SERVICE_SALES_LINE_WRITES_ENABLED) {
    throw new Error(
      "SERVICE sales lines are not enabled yet (Phase 1 foundation). Shared readers and Phase 4 DB contract must land first.",
    );
  }
}
