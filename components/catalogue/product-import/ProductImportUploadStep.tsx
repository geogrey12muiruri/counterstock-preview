"use client";

import type { RefObject } from "react";
import { FIELD_INPUT, FIELD_LABEL } from "@/lib/ui/app-shell-styles";

type ProductImportUploadStepProps = {
  fileRef: RefObject<HTMLInputElement | null>;
  pending: boolean;
  enableForStore: boolean;
  onEnableForStoreChange: (value: boolean) => void;
  activate: boolean;
  onActivateChange: (value: boolean) => void;
  showAdvanced: boolean;
  onToggleAdvanced: () => void;
  createMissingCategories: boolean;
  onCreateMissingCategoriesChange: (value: boolean) => void;
  useAi: boolean;
  onUseAiChange: (value: boolean) => void;
  onFileChosen: (file: File) => void;
};

export function ProductImportUploadStep({
  fileRef,
  pending,
  enableForStore,
  onEnableForStoreChange,
  activate,
  onActivateChange,
  showAdvanced,
  onToggleAdvanced,
  createMissingCategories,
  onCreateMissingCategoriesChange,
  useAi,
  onUseAiChange,
  onFileChosen,
}: ProductImportUploadStepProps) {
  return (
    <div className="space-y-4">
      <div className="space-y-2 text-sm text-muted-foreground">
        <label className="flex items-center gap-2 text-foreground">
          <input
            type="checkbox"
            checked={enableForStore}
            onChange={(e) => onEnableForStoreChange(e.target.checked)}
            disabled={pending}
          />
          Enable for this store
        </label>
        <label className="flex items-center gap-2 text-foreground">
          <input
            type="checkbox"
            checked={activate}
            onChange={(e) => onActivateChange(e.target.checked)}
            disabled={pending}
          />
          Activate after create
        </label>
        <button
          type="button"
          className="text-xs text-primary underline-offset-2 hover:underline"
          onClick={onToggleAdvanced}
        >
          {showAdvanced ? "Hide options" : "More options"}
        </button>
        {showAdvanced ? (
          <div className="space-y-2 pl-1">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={createMissingCategories}
                onChange={(e) =>
                  onCreateMissingCategoriesChange(e.target.checked)
                }
                disabled={pending}
              />
              Create missing categories
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={useAi}
                onChange={(e) => onUseAiChange(e.target.checked)}
                disabled={pending}
              />
              AI column suggestions (optional API key)
            </label>
          </div>
        ) : null}
      </div>
      <div className="space-y-1">
        <label className={FIELD_LABEL} htmlFor="import-file">
          CSV or Excel file
        </label>
        <input
          id="import-file"
          ref={fileRef}
          type="file"
          accept=".csv,.tsv,.txt,.xlsx,.xls,.xlsm,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={pending}
          className={`${FIELD_INPUT} file:mr-3 file:rounded-sm file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-foreground`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFileChosen(file);
          }}
        />
        <p className="text-xs text-muted-foreground">
          Prefer Template headers to skip column matching. Max 500 rows.
        </p>
        {pending ? (
          <p className="text-sm text-muted-foreground">Analyzing…</p>
        ) : null}
      </div>
    </div>
  );
}
