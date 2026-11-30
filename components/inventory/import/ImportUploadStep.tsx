"use client";

import type { RefObject } from "react";
import type { InventoryImportDefaultMode } from "@/lib/inventory/inventory-import-client";
import type { InventoryWarehouseOption } from "@/components/inventory/inventory-types";
import { FIELD_INPUT, FIELD_LABEL } from "@/lib/ui/app-shell-styles";

type ImportUploadStepProps = {
  fileRef: RefObject<HTMLInputElement | null>;
  defaultMode: InventoryImportDefaultMode;
  onDefaultModeChange: (mode: InventoryImportDefaultMode) => void;
  eligibleWarehouses: InventoryWarehouseOption[];
  defaultWarehouseId: string | null;
  onDefaultWarehouseChange: (warehouseId: string) => void;
  selectedWarehouseName: string | null;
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
  eligibleWarehouses,
  defaultWarehouseId,
  onDefaultWarehouseChange,
  selectedWarehouseName,
  pending,
  filename,
  phaseIsUpload,
  sheetNames,
  sheetName,
  onSheetChange,
  onFileChosen,
}: ImportUploadStepProps) {
  const multiWarehouse = eligibleWarehouses.length > 1;

  return (
    <>
      <div className="space-y-2 rounded-md border border-border bg-muted/20 px-3 py-2.5 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">Before you import stock</p>
        <ul className="list-disc space-y-1 pl-4 text-xs leading-5">
          <li>
            Products must already exist in your catalogue. Stock import matches
            by <span className="text-foreground">SKU</span> — it does not create
            products, categories, or prices.
          </li>
          <li>
            Columns like product name, cost, or selling price are ignored here.
            Keep those in Products.
          </li>
          <li>
            <span className="text-foreground">Opening</span> sets the first
            on-hand count for a stock area × SKU.{" "}
            <span className="text-foreground">Receipt</span> adds more only
            after opening exists. Opening cannot be set twice.
          </li>
        </ul>
      </div>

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
            Used when the file has no Mode column, or a Mode cell is blank.
          </p>
        </div>

        <div className="space-y-1">
          <label className={FIELD_LABEL} htmlFor="inv-imp-wh">
            Stock destination
          </label>
          {multiWarehouse ? (
            <select
              id="inv-imp-wh"
              className={FIELD_INPUT}
              value={defaultWarehouseId ?? ""}
              disabled={pending}
              onChange={(e) => onDefaultWarehouseChange(e.target.value)}
            >
              <option value="">— choose stock area —</option>
              {eligibleWarehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          ) : (
            <p
              id="inv-imp-wh"
              className="rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
            >
              {selectedWarehouseName ?? "No active stock area"}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {multiWarehouse
              ? "Used when the file has no Warehouse column (or a cell is blank). A Warehouse column in the file still wins per row."
              : "Your only active stock area is used when the file has no Warehouse column. Row values still win when present."}
          </p>
        </div>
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
            Prefer the Template headers (warehouse, sku, quantity, notes, mode).
          </p>
        )}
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
