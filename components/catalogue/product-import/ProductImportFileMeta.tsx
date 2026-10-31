"use client";

import { FIELD_INPUT, FIELD_LABEL } from "@/lib/ui/app-shell-styles";

type ProductImportFileMetaProps = {
  filename: string | null;
  sheetName: string;
  sheetNames: string[];
  pending: boolean;
  onSheetChange: (sheet: string) => void;
};

/** Filename + optional sheet picker shown on map/preview phases. */
export function ProductImportFileMeta({
  filename,
  sheetName,
  sheetNames,
  pending,
  onSheetChange,
}: ProductImportFileMetaProps) {
  return (
    <div className="space-y-3">
      {filename ? (
        <p className="text-xs text-muted-foreground">
          File: {filename}
          {sheetName ? ` · sheet ${sheetName}` : ""}
        </p>
      ) : null}

      {sheetNames.length > 1 ? (
        <div className="space-y-1">
          <label className={FIELD_LABEL} htmlFor="sheet-select">
            Sheet
          </label>
          <select
            id="sheet-select"
            className={FIELD_INPUT}
            value={sheetName}
            disabled={pending}
            onChange={(e) => onSheetChange(e.target.value)}
          >
            {sheetNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </div>
  );
}
