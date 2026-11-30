"use client";

import type { InventoryImportReport } from "@/lib/inventory/inventory-import-client";
import {
  DATA_TABLE,
  DATA_TABLE_WRAP,
  DATA_TD,
  DATA_TD_MUTED,
  DATA_TH,
} from "@/lib/ui/app-shell-styles";

type ImportResultsStepProps = {
  report: InventoryImportReport;
  duplicateWarning: string | null;
};

function statusLabel(status: string): string {
  switch (status) {
    case "POSTED":
      return "Posted";
    case "FAILED_BUSINESS":
      return "Business failure";
    case "FAILED_RETRYABLE":
      return "Retryable failure";
    case "INVALID":
      return "Invalid";
    case "PENDING":
      return "Pending";
    default:
      return status;
  }
}

export function ImportResultsStep({
  report,
  duplicateWarning,
}: ImportResultsStepProps) {
  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-medium text-foreground">Import outcomes</p>
        <p className="text-sm text-muted-foreground">
          Batch {report.batchId.slice(0, 10)}… · status{" "}
          <span className="text-foreground">{report.batchStatus}</span> ·{" "}
          {report.succeeded} posted · {report.failed} failed · {report.pending}{" "}
          pending
        </p>
      </div>

      {duplicateWarning ? (
        <p className="text-xs text-warning">{duplicateWarning}</p>
      ) : null}

      {report.expired ? (
        <p className="text-xs text-danger">
          Unfinished payload expired after 30 days. Posted rows and stock
          movements remain; remaining rows cannot resume.
        </p>
      ) : null}

      <div className={DATA_TABLE_WRAP}>
        <table className={DATA_TABLE}>
          <thead>
            <tr>
              <th className={DATA_TH}>Row</th>
              <th className={DATA_TH}>Status</th>
              <th className={DATA_TH}>Detail</th>
            </tr>
          </thead>
          <tbody>
            {report.results.map((r) => (
              <tr key={r.rowKey}>
                <td className={DATA_TD}>{r.row}</td>
                <td className={DATA_TD}>{statusLabel(r.status)}</td>
                <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                  {r.ok
                    ? `Movement ${r.movementId.slice(0, 8)}…`
                    : (r.error ?? r.code ?? "—")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
