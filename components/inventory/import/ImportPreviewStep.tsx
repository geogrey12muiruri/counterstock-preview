"use client";

import type { InventoryImportPreviewResponse } from "@/lib/inventory/inventory-import-client";
import {
  BTN_GHOST,
  DATA_TABLE,
  DATA_TABLE_WRAP,
  DATA_TD,
  DATA_TD_MUTED,
  DATA_TH,
} from "@/lib/ui/app-shell-styles";

type ImportPreviewStepProps = {
  preview: InventoryImportPreviewResponse;
  pending: boolean;
  onEditMapping: () => void;
};

export function ImportPreviewStep({
  preview,
  pending,
  onEditMapping,
}: ImportPreviewStepProps) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-foreground">
          Preview before import
        </p>
        <button
          type="button"
          className={BTN_GHOST}
          disabled={pending}
          onClick={onEditMapping}
        >
          Change column mapping
        </button>
      </div>
      <p className="text-sm text-muted-foreground">
        {preview.rowCount} source row{preview.rowCount === 1 ? "" : "s"}
        {preview.sampleRows.length > 0
          ? ` · showing first ${Math.min(6, preview.sampleRows.length)} valid`
          : ""}
        {preview.tooManyRows ? " · over 500 limit" : ""}
        {preview.duplicateKeys.length > 0
          ? " · duplicates must be removed"
          : ""}
        {preview.warehouseContext?.defaultWarehouseText
          ? ` · default destination ${preview.warehouseContext.defaultWarehouseText}`
          : ""}
      </p>
      {preview.warnings[0] ? (
        <p className="text-xs text-warning">
          {preview.warnings[0]}
          {preview.warnings.length > 1
            ? ` (+${preview.warnings.length - 1} more)`
            : ""}
        </p>
      ) : null}
      {preview.sampleRows.length > 0 ? (
        <div className={DATA_TABLE_WRAP}>
          <table className={DATA_TABLE}>
            <thead>
              <tr>
                <th className={DATA_TH}>Warehouse</th>
                <th className={DATA_TH}>SKU</th>
                <th className={DATA_TH}>Qty</th>
                <th className={DATA_TH}>Mode</th>
              </tr>
            </thead>
            <tbody>
              {preview.sampleRows.slice(0, 6).map((r) => (
                <tr key={r.row}>
                  <td className={DATA_TD}>{r.warehouse}</td>
                  <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>{r.sku}</td>
                  <td className={DATA_TD}>{r.quantity}</td>
                  <td className={DATA_TD}>{r.mode}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          No valid rows after reading the file. Check quantities are whole
          numbers &gt; 0, or adjust mapping.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Click <span className="font-medium text-foreground">Import</span> to
        create a durable batch and post rows. Retries of the same import keep
        the same submission so already-posted rows are not duplicated.
      </p>
    </div>
  );
}
