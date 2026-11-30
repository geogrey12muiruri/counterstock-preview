"use client";

import { FlashMessage } from "@/components/shared/FlashMessage";
import { FormSidePanel } from "@/components/shared/FormSidePanel";
import { ImportMappingStep } from "@/components/inventory/import/ImportMappingStep";
import { ImportPhaseIndicator } from "@/components/inventory/import/ImportPhaseIndicator";
import { ImportPreviewStep } from "@/components/inventory/import/ImportPreviewStep";
import { ImportResultsStep } from "@/components/inventory/import/ImportResultsStep";
import { ImportUploadStep } from "@/components/inventory/import/ImportUploadStep";
import { useInventoryImportFlow } from "@/components/inventory/import/useInventoryImportFlow";
import type { InventoryWarehouseOption } from "@/components/inventory/inventory-types";
import { BTN_GHOST, BTN_PRIMARY } from "@/lib/ui/app-shell-styles";

type InventoryImportPanelProps = {
  storeId: string;
  warehouses: InventoryWarehouseOption[];
  open: boolean;
  onClose: () => void;
  onComplete: (summary: string) => void;
};

/**
 * Stock import side panel — thin shell over the import flow hook + step views.
 * Flow: upload → map columns if needed → preview → import → durable results.
 */
export function InventoryImportPanel({
  storeId,
  warehouses,
  open,
  onClose,
  onComplete,
}: InventoryImportPanelProps) {
  const flow = useInventoryImportFlow({
    storeId,
    warehouses,
    open,
    onClose,
    onComplete,
  });

  const primaryLabel =
    flow.phase === "results"
      ? flow.canResume
        ? flow.pending
          ? "Resuming…"
          : "Resume failed rows"
        : flow.pending
          ? "Working…"
          : "Done"
      : flow.pending
        ? "Working…"
        : "Import";

  function onPrimary() {
    if (flow.phase === "results") {
      if (flow.canResume) {
        void flow.onResume();
        return;
      }
      flow.finishWithSummary();
      return;
    }
    void flow.onCommit();
  }

  return (
    <FormSidePanel
      open={open}
      title="Import stock"
      description="Bring on-hand quantities into a stock area for products that already exist. Opening sets the first count; Receipt adds more after opening. Retries keep the same submission so posted rows are not duplicated."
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
              disabled={
                flow.pending ||
                (flow.phase === "results"
                  ? false
                  : !flow.canCommit)
              }
              onClick={onPrimary}
            >
              {primaryLabel}
            </button>
          </div>
        </>
      }
    >
      <div className="space-y-4">
        <ImportPhaseIndicator phase={flow.phase} />

        {flow.phase !== "results" ? (
          <ImportUploadStep
            fileRef={flow.fileRef}
            defaultMode={flow.defaultMode}
            onDefaultModeChange={flow.setDefaultMode}
            eligibleWarehouses={flow.eligibleWarehouses}
            defaultWarehouseId={flow.defaultWarehouseId}
            onDefaultWarehouseChange={flow.changeDefaultWarehouse}
            selectedWarehouseName={flow.selectedWarehouse?.name ?? null}
            pending={flow.pending}
            filename={flow.filename}
            phaseIsUpload={flow.phase === "upload"}
            sheetNames={flow.sheetNames}
            sheetName={flow.sheetName}
            onSheetChange={flow.changeSheet}
            onFileChosen={(file) => void flow.onFileChosen(file)}
          />
        ) : null}

        {flow.phase === "map" ? (
          <ImportMappingStep
            sourceHeaders={flow.sourceHeaders}
            columns={flow.columns}
            missingRequired={flow.missingRequired}
            normalizeError={flow.preview?.normalizeError ?? null}
            pending={flow.pending}
            warehouseRequired={flow.warehouseRequired}
            destinationLabel={flow.selectedWarehouse?.name ?? null}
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

        {flow.phase === "results" && flow.report ? (
          <ImportResultsStep
            report={flow.report}
            duplicateWarning={flow.duplicateWarning}
          />
        ) : null}

        {flow.error ? (
          <FlashMessage tone="danger">{flow.error}</FlashMessage>
        ) : null}
      </div>
    </FormSidePanel>
  );
}
