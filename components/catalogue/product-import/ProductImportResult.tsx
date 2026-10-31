"use client";

import { FlashMessage } from "@/components/shared/FlashMessage";
import type { ImportReport } from "@/components/catalogue/product-import/types";

type ProductImportResultProps = {
  report: ImportReport;
};

export function ProductImportResult({ report }: ProductImportResultProps) {
  const skipped = report.skipped ?? 0;
  const existing = report.existing ?? 0;
  const attempted = report.succeeded + report.failed;
  return (
    <div className="space-y-3">
      {report.failed > 0 ? (
        <FlashMessage tone="danger">
          <span className="font-medium">{report.succeeded}</span> created ·{" "}
          <span className="font-medium">{report.failed}</span> failed ·{" "}
          {attempted} total
        </FlashMessage>
      ) : attempted > 0 ? (
        <FlashMessage tone="success">
          All {attempted} rows imported successfully (
          <span className="font-medium">{report.succeeded}</span> created).
        </FlashMessage>
      ) : (
        <FlashMessage tone="success">
          Nothing new to import — every product in this file is already in the
          catalogue.
        </FlashMessage>
      )}
      {existing > 0 ? (
        <p className="text-xs text-muted-foreground">
          {existing} product{existing === 1 ? " is" : "s are"} already in the
          catalogue and {existing === 1 ? "was" : "were"} left unchanged.
        </p>
      ) : null}
      {skipped > 0 ? (
        <p className="text-xs text-muted-foreground">
          {skipped} row{skipped === 1 ? "" : "s"} without a name {skipped === 1 ? "was" : "were"} skipped.
        </p>
      ) : null}
      <p className="text-sm text-muted-foreground">
        Successful rows are already in the catalogue. Failed rows were skipped —
        we don&apos;t leave half-written products. Download failures, fix the
        file (especially SKUs), and import again.
      </p>
      {report.failed > 0 ? (
        <ul className="max-h-48 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-danger">
          {report.results
            .filter((r) => !r.ok)
            .slice(0, 40)
            .map((r) =>
              !r.ok ? (
                <li key={`err-${r.row}`}>
                  Row {r.row}
                  {r.name ? ` (${r.name})` : ""}: {r.error}
                </li>
              ) : null,
            )}
        </ul>
      ) : null}
    </div>
  );
}
