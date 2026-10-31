"use client";

import { FlashMessage } from "@/components/shared/FlashMessage";
import { FormSidePanel } from "@/components/shared/FormSidePanel";
import { ImportMappingStep } from "@/components/inventory/import/ImportMappingStep";
import { ImportPhaseIndicator } from "@/components/inventory/import/ImportPhaseIndicator";
import { ImportPreviewStep } from "@/components/inventory/import/ImportPreviewStep";
import { ImportUploadStep } from "@/components/inventory/import/ImportUploadStep";
import { useInventoryImportFlow } from "@/components/inventory/import/useInventoryImportFlow";
import { BTN_GHOST, BTN_PRIMARY } from "@/lib/ui/app-shell-styles";

type InventoryImportPanelProps = {
  storeId: string;
  open: boolean;
  onClose: () => void;
  onComplete: (summary: string) => void;
};

/**
 * Stock import side panel — thin shell over the import flow hook + step views.
 * Flow: upload → map columns if needed → preview → import.
 */
export function InventoryImportPanel({
  storeId,
  open,
  onClose,
  onComplete,
}: InventoryImportPanelProps) {
  const flow = useInventoryImportFlow({
    storeId,
    open,
    onClose,
    onComplete,
  });

  return (
    <FormSidePanel
      open={open}
      title="Import stock"
      description="Upload a spreadsheet, confirm columns if needed, preview rows, then import. Default Opening for first-time rows; Receipt only works after opening exists for that warehouse × SKU."
      onClose={flow.handleClose}
      closeDisabled={flow.pending}
      footer={
        <>
          <button
            type="button"
            className={BTN_GHOST}
            onClick={() => {
              window.location.assign("/api/inventory/import");
            }}
          >
            Template
          </button>
          <div className="flex flex-1 justify-end gap-2">
            <button
              type="button"
              className={BTN_GHOST}
              disabled={flow.pending}
              onClick={flow.handleClose}
            >
              Cancel
            </button>
            <button
              type="button"
              className={BTN_PRIMARY}
              disabled={flow.pending || !flow.canCommit}
              onClick={() => void flow.onCommit()}
            >
              {flow.pending ? "Working…" : "Import"}
            </button>
          </div>
        </>
      }
    >
      <div className="space-y-4">
        <ImportPhaseIndicator phase={flow.phase} />

        <ImportUploadStep
          fileRef={flow.fileRef}
          defaultMode={flow.defaultMode}
          onDefaultModeChange={flow.setDefaultMode}
          pending={flow.pending}
          filename={flow.filename}
          phaseIsUpload={flow.phase === "upload"}
          sheetNames={flow.sheetNames}
          sheetName={flow.sheetName}
          onSheetChange={flow.changeSheet}
          onFileChosen={(file) => void flow.onFileChosen(file)}
        />

        {flow.phase === "map" ? (
          <ImportMappingStep
            sourceHeaders={flow.sourceHeaders}
            columns={flow.columns}
            missingRequired={flow.missingRequired}
            normalizeError={flow.preview?.normalizeError ?? null}
            pending={flow.pending}
            onColumnChange={flow.updateColumn}
          />
        ) : null}

        {flow.phase === "preview" && flow.preview ? (
          <ImportPreviewStep
            preview={flow.preview}
            pending={flow.pending}
            onEditMapping={() => flow.setPhase("map")}
          />
        ) : null}

        {flow.error ? (
          <FlashMessage tone="danger">{flow.error}</FlashMessage>
        ) : null}
      </div>
    </FormSidePanel>
  );
}
