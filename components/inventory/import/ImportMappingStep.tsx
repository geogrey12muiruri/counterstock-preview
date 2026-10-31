"use client";

import {
  INVENTORY_IMPORT_FIELD_META,
  INVENTORY_IMPORT_FIELDS,
  type InventoryColumnMapping,
} from "@/lib/inventory/import-columns";
import { FIELD_INPUT, FIELD_LABEL } from "@/lib/ui/app-shell-styles";

type ImportMappingStepProps = {
  sourceHeaders: string[];
  columns: InventoryColumnMapping;
  missingRequired: string[];
  normalizeError: string | null;
  pending: boolean;
  onColumnChange: (
    field: keyof InventoryColumnMapping,
    value: string,
  ) => void;
};

export function ImportMappingStep({
  sourceHeaders,
  columns,
  missingRequired,
  normalizeError,
  pending,
  onColumnChange,
}: ImportMappingStepProps) {
  if (sourceHeaders.length === 0) return null;

  return (
    <div className="space-y-3 rounded-md border border-warning/30 bg-warning/5 p-3">
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">
          Match your file columns
        </p>
        <p className="text-sm text-muted-foreground">
          We couldn&apos;t auto-detect every required field. Your file&apos;s
          headers are listed below — tell us which one is Warehouse, SKU, and
          Quantity. Preview builds automatically once those three are set.
        </p>
        <p className="text-xs text-muted-foreground">
          Headers found:{" "}
          <span className="text-foreground/80">
            {sourceHeaders.join(", ")}
          </span>
        </p>
        {missingRequired.length > 0 ? (
          <p className="text-xs text-warning">
            Still needed: {missingRequired.join(", ")}
          </p>
        ) : null}
        {normalizeError ? (
          <p className="text-xs text-danger">{normalizeError}</p>
        ) : null}
      </div>
      <div className="grid gap-3">
        {INVENTORY_IMPORT_FIELDS.map((field) => (
          <label key={field} className="space-y-1 text-sm">
            <span className={FIELD_LABEL}>
              {INVENTORY_IMPORT_FIELD_META[field].label}
              {INVENTORY_IMPORT_FIELD_META[field].required ? " *" : ""}
            </span>
            <select
              className={FIELD_INPUT}
              value={columns[field] ?? ""}
              onChange={(e) => onColumnChange(field, e.target.value)}
            >
              <option value="">— not in this file —</option>
              {sourceHeaders.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
            <span className="block text-xs text-muted-foreground">
              {INVENTORY_IMPORT_FIELD_META[field].help}
            </span>
          </label>
        ))}
      </div>
      {pending ? (
        <p className="text-xs text-muted-foreground">Building preview…</p>
      ) : null}
    </div>
  );
}
