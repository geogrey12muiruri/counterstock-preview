"use client";

import { FlashMessage } from "@/components/shared/FlashMessage";
import {
  BTN_GHOST,
  DATA_TABLE,
  DATA_TABLE_WRAP,
  DATA_TD,
  DATA_TD_MUTED,
  DATA_TH,
} from "@/lib/ui/app-shell-styles";
import type { PreviewResponse } from "@/components/catalogue/product-import/types";

type ProductImportPreviewStepProps = {
  preview: PreviewResponse;
  pending: boolean;
  onEditMapping: () => void;
};

export function ProductImportPreviewStep({
  preview,
  pending,
  onEditMapping,
}: ProductImportPreviewStepProps) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-foreground">Preview</p>
        <button
          type="button"
          className={BTN_GHOST}
          disabled={pending}
          onClick={onEditMapping}
        >
          Change mapping
        </button>
      </div>
      {preview.normalizeError ? (
        <FlashMessage tone="danger">{preview.normalizeError}</FlashMessage>
      ) : null}
      {preview.tooManyRows ? (
        <FlashMessage tone="danger">
          {preview.rowCount} rows (max 500). Split the file.
        </FlashMessage>
      ) : null}
      {preview.normalized?.warnings?.[0] ? (
        <p className="text-xs text-warning">
          {preview.normalized.warnings[0]}
          {preview.normalized.warnings.length > 1
            ? ` (+${preview.normalized.warnings.length - 1})`
            : ""}
        </p>
      ) : null}
      {preview.normalized ? (
        <>
          <p className="text-sm text-muted-foreground">
            First {preview.normalized.sampleRows.length} of{" "}
            {Math.max(
              preview.rowCount - (preview.normalized.blankNameRows ?? 0),
              0,
            )}{" "}
            rows — nothing is saved until you import.
          </p>
          <div className={DATA_TABLE_WRAP}>
            <table className={DATA_TABLE}>
              <thead>
                <tr>
                  {preview.normalized.headers.slice(0, 5).map((h) => (
                    <th key={h} className={DATA_TH}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.normalized.sampleRows.slice(0, 6).map((row, i) => (
                  <tr key={`prev-${i}`}>
                    {preview.normalized!.headers.slice(0, 5).map((h) => (
                      <td key={h} className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                        {row[h] || "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}
