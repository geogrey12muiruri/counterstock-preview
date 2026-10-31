"use client";

import { useState } from "react";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { FormSidePanel } from "@/components/shared/FormSidePanel";
import { ProductImportFileMeta } from "@/components/catalogue/product-import/ProductImportFileMeta";
import { ProductImportMappingStep } from "@/components/catalogue/product-import/ProductImportMappingStep";
import { ProductImportPhaseIndicator } from "@/components/catalogue/product-import/ProductImportPhaseIndicator";
import { ProductImportPreviewStep } from "@/components/catalogue/product-import/ProductImportPreviewStep";
import { ProductImportResult } from "@/components/catalogue/product-import/ProductImportResult";
import { ProductImportUploadStep } from "@/components/catalogue/product-import/ProductImportUploadStep";
import { useProductImportFlow } from "@/components/catalogue/product-import/useProductImportFlow";
import type { ImportReport } from "@/components/catalogue/product-import/types";
import { ChevronDownIcon } from "@/components/layout/header/HeaderIcons";
import { HeaderPopover } from "@/components/layout/header/HeaderPopover";
import { BTN_GHOST, BTN_PRIMARY } from "@/lib/ui/app-shell-styles";
import { BRAND_ACTION_QUIET } from "@/lib/ui/data-surface-styles";
import { cn } from "@/lib/utils";

export type { ImportReport };

type ProductImportExportProps = {
  storeId: string;
  showAll: boolean;
  canWrite: boolean;
  onImportComplete?: (report: ImportReport) => void;
};

/**
 * Catalogue import/export menu — thin shell over the import flow hook + steps.
 * Failed rows are not edited in-app: download a failure CSV, fix, re-import.
 */
export function ProductImportExport({
  storeId,
  showAll,
  canWrite,
  onImportComplete,
}: ProductImportExportProps) {
  const [panelOpen, setPanelOpen] = useState(false);

  const flow = useProductImportFlow({
    storeId,
    canWrite,
    panelOpen,
    ...(onImportComplete ? { onImportComplete } : {}),
    onPanelClose: () => setPanelOpen(false),
  });

  const items: Array<{ id: string; label: string; hint: string; run: () => void }> = [
    {
      id: "export",
      label: "Export CSV",
      hint: showAll ? "Whole catalogue" : "Products enabled in this store",
      run: () => {
        const qs = new URLSearchParams({ storeId });
        if (showAll) qs.set("showAll", "1");
        window.location.href = `/api/catalogue/products/export?${qs}`;
      },
    },
    ...(canWrite
      ? [
          {
            id: "template",
            label: "Download template",
            hint: "Blank file with the expected columns",
            run: () => {
              window.location.href = "/api/catalogue/products/import";
            },
          },
          {
            id: "import",
            label: "Import products…",
            hint: "CSV or spreadsheet, with a preview first",
            run: () => {
              flow.openPanelFresh();
              setPanelOpen(true);
            },
          },
        ]
      : []),
  ];

  return (
    <>
      <HeaderPopover
        label="Import or export products"
        triggerClassName={BRAND_ACTION_QUIET}
        panelClassName="mt-2 w-[min(18rem,calc(100vw-2rem))] py-1.5"
        trigger={({ open }) => (
          <>
            Import / export
            <ChevronDownIcon
              className={cn("size-4 transition", open && "rotate-180")}
            />
          </>
        )}
      >
        {(close) => (
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="block w-full px-4 py-2.5 text-left transition hover:bg-surface-hover focus-visible:bg-surface-selected focus-visible:outline-none"
                  onClick={() => {
                    close();
                    item.run();
                  }}
                >
                  <span className="block text-sm font-medium text-foreground">
                    {item.label}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {item.hint}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </HeaderPopover>

      <FormSidePanel
        open={panelOpen}
        title="Import catalogue"
        description="Upload → match columns if needed → preview → import. Successful rows are created immediately; failed rows stay out of the catalogue."
        onClose={flow.closePanel}
        closeDisabled={flow.pending}
        footer={
          flow.phase === "report" ? (
            <div className="flex w-full flex-wrap justify-end gap-2">
              {flow.report && flow.report.failed > 0 ? (
                <button
                  type="button"
                  className={BTN_GHOST}
                  onClick={flow.downloadFailedRows}
                >
                  Download failures
                </button>
              ) : null}
              <button
                type="button"
                className={BTN_PRIMARY}
                onClick={flow.finishAndClose}
              >
                Done
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                className={BTN_GHOST}
                disabled={flow.pending}
                onClick={flow.closePanel}
              >
                Cancel
              </button>
              {flow.phase === "map" ? (
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  disabled={flow.pending || !flow.columns.name}
                  onClick={() => void flow.onRefreshPreview()}
                >
                  {flow.pending ? "Working…" : "Continue to preview"}
                </button>
              ) : null}
              {flow.phase === "preview" ? (
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  disabled={flow.pending || !flow.canCommit}
                  onClick={() => void flow.onImport()}
                >
                  {flow.pending
                    ? flow.importProgress
                      ? `Importing ${flow.importProgress.done}/${flow.importProgress.total}…`
                      : "Importing…"
                    : `Import ${flow.importableRowCount} rows`}
                </button>
              ) : null}
            </>
          )
        }
      >
        <div className="space-y-4">
          <ProductImportPhaseIndicator phase={flow.phase} />

          {flow.phase === "upload" ? (
            <ProductImportUploadStep
              fileRef={flow.fileRef}
              pending={flow.pending}
              enableForStore={flow.enableForStore}
              onEnableForStoreChange={flow.setEnableForStore}
              activate={flow.activate}
              onActivateChange={flow.setActivate}
              showAdvanced={flow.showAdvanced}
              onToggleAdvanced={() => flow.setShowAdvanced((v) => !v)}
              createMissingCategories={flow.createMissingCategories}
              onCreateMissingCategoriesChange={flow.setCreateMissingCategories}
              useAi={flow.useAi}
              onUseAiChange={flow.setUseAi}
              onFileChosen={(file) => void flow.previewUpload(file)}
            />
          ) : null}

          {(flow.phase === "map" || flow.phase === "preview") && (
            <div className="space-y-3">
              <ProductImportFileMeta
                filename={flow.filename}
                sheetName={flow.sheetName}
                sheetNames={flow.sheetNames}
                pending={flow.pending}
                onSheetChange={(name) => {
                  if (flow.uploadFile) {
                    void flow.previewUpload(flow.uploadFile, {
                      sheetName: name,
                    });
                  }
                }}
              />

              {flow.phase === "map" ? (
                <ProductImportMappingStep
                  sourceHeaders={flow.sourceHeaders}
                  columns={flow.columns}
                  pending={flow.pending}
                  suggestSource={flow.suggestSource}
                  aiNote={flow.aiNote}
                  normalizeError={flow.preview?.normalizeError ?? null}
                  showAdvanced={flow.showAdvanced}
                  profiles={flow.profiles}
                  selectedProfileId={flow.selectedProfileId}
                  profileName={flow.profileName}
                  onProfileNameChange={flow.setProfileName}
                  onApplyProfile={flow.applyProfile}
                  onSaveProfile={() => void flow.onSaveProfile()}
                  onColumnChange={flow.updateColumn}
                />
              ) : null}

              {flow.phase === "preview" && flow.preview ? (
                <ProductImportPreviewStep
                  preview={flow.preview}
                  pending={flow.pending}
                  onEditMapping={() => flow.setPhase("map")}
                />
              ) : null}
            </div>
          )}

          {flow.phase === "report" && flow.report ? (
            <ProductImportResult report={flow.report} />
          ) : null}

          {flow.error ? (
            <FlashMessage tone="danger">{flow.error}</FlashMessage>
          ) : null}
        </div>
      </FormSidePanel>
    </>
  );
}
