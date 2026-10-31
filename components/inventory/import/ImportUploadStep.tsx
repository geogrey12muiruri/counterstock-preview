"use client";

import type { RefObject } from "react";
import type { InventoryImportDefaultMode } from "@/lib/inventory/inventory-import-client";
import { FIELD_INPUT, FIELD_LABEL } from "@/lib/ui/app-shell-styles";

type ImportUploadStepProps = {
  fileRef: RefObject<HTMLInputElement | null>;
  defaultMode: InventoryImportDefaultMode;
  onDefaultModeChange: (mode: InventoryImportDefaultMode) => void;
  pending: boolean;
  filename: string | null;
  phaseIsUpload: boolean;
  sheetNames: string[];
  sheetName: string;
  onSheetChange: (sheet: string) => void;
  onFileChosen: (file: File | null) => void;
};

export function ImportUploadStep({
  fileRef,
  defaultMode,
  onDefaultModeChange,
  pending,
  filename,
  phaseIsUpload,
  sheetNames,
  sheetName,
  onSheetChange,
  onFileChosen,
}: ImportUploadStepProps) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label className={FIELD_LABEL} htmlFor="inv-imp-mode">
            Default mode
          </label>
          <select
            id="inv-imp-mode"
            className={FIELD_INPUT}
            value={defaultMode}
            disabled={pending}
            onChange={(e) =>
              onDefaultModeChange(
                e.target.value === "receipt" ? "receipt" : "opening",
              )
            }
          >
            <option value="opening">Opening stock</option>
            <option value="receipt">Receipt</option>
          </select>
          <p className="text-xs text-muted-foreground">
            Used when the file has no Mode column. Receipt requires opening
            already set for that row.
          </p>
        </div>
        <div className="space-y-1">
          <label className={FIELD_LABEL} htmlFor="inv-imp-file">
            File
          </label>
          <input
            id="inv-imp-file"
            ref={fileRef}
            type="file"
            accept=".csv,.xlsx,.xls,text/csv"
            className={FIELD_INPUT}
            disabled={pending}
            onChange={(e) => void onFileChosen(e.target.files?.[0] ?? null)}
          />
          {filename ? (
            <p className="truncate text-xs text-muted-foreground">
              {filename}
              {pending && phaseIsUpload ? " · reading…" : ""}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Prefer the Template headers to skip column matching.
            </p>
          )}
        </div>
      </div>

      {sheetNames.length > 1 ? (
        <div className="space-y-1">
          <label className={FIELD_LABEL} htmlFor="inv-imp-sheet">
            Sheet
          </label>
          <select
            id="inv-imp-sheet"
            className={FIELD_INPUT}
            value={sheetName}
            disabled={pending}
            onChange={(e) => onSheetChange(e.target.value)}
          >
            {sheetNames.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </>
  );
}
