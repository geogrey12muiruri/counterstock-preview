"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  requiredInventoryFieldsMissing,
  type InventoryColumnMapping,
} from "@/lib/inventory/import-columns";
import {
  commitInventoryImport,
  createInventoryImportSubmissionKey,
  previewInventoryImport,
  resumeInventoryImport,
  type InventoryImportDefaultMode,
  type InventoryImportPreviewResponse,
  type InventoryImportReport,
} from "@/lib/inventory/inventory-import-client";
import type { InventoryWarehouseOption } from "@/components/inventory/inventory-types";

export type InventoryImportPhase = "upload" | "map" | "preview" | "results";

type UseInventoryImportFlowArgs = {
  storeId: string;
  open: boolean;
  warehouses: InventoryWarehouseOption[];
  onComplete: (summary: string) => void;
  onClose: () => void;
};

function summarizeReport(report: InventoryImportReport): string {
  const parts = [
    `Import ${report.batchStatus.toLowerCase()}: ${report.succeeded} posted`,
    `${report.failed} failed`,
    `${report.pending} pending`,
  ];
  if (report.expired) {
    parts.push("batch expired (posted stock kept)");
  }
  return parts.join(", ") + ".";
}

function pickInitialWarehouseId(
  warehouses: InventoryWarehouseOption[],
): string | null {
  const active = warehouses.filter((w) => w.status === "active");
  if (active.length === 1) return active[0]!.id;
  return null;
}

export function useInventoryImportFlow({
  storeId,
  open,
  warehouses,
  onComplete,
  onClose,
}: UseInventoryImportFlowArgs) {
  const fileRef = useRef<HTMLInputElement>(null);
  const autoPreviewKey = useRef("");
  /** Stable across retries of the same logical commit (D-G23-4). */
  const submissionKeyRef = useRef<string | null>(null);

  const eligibleWarehouses = useMemo(
    () => warehouses.filter((w) => w.status === "active"),
    [warehouses],
  );

  const [defaultMode, setDefaultMode] =
    useState<InventoryImportDefaultMode>("opening");
  const [defaultWarehouseId, setDefaultWarehouseId] = useState<string | null>(
    () => pickInitialWarehouseId(warehouses),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [csvText, setCsvText] = useState<string | null>(null);
  const [sourceHeaders, setSourceHeaders] = useState<string[]>([]);
  const [columns, setColumns] = useState<InventoryColumnMapping>({});
  const [preview, setPreview] =
    useState<InventoryImportPreviewResponse | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [sheetName, setSheetName] = useState("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<InventoryImportPhase>("upload");
  const [filename, setFilename] = useState<string | null>(null);
  const [report, setReport] = useState<InventoryImportReport | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);

  function reset() {
    setCsvText(null);
    setSourceHeaders([]);
    setColumns({});
    setPreview(null);
    setSheetNames([]);
    setSheetName("");
    setUploadFile(null);
    setPhase("upload");
    setFilename(null);
    setError(null);
    setPending(false);
    setReport(null);
    setDuplicateWarning(null);
    setDefaultWarehouseId(pickInitialWarehouseId(warehouses));
    submissionKeyRef.current = null;
    autoPreviewKey.current = "";
    if (fileRef.current) fileRef.current.value = "";
  }

  function handleClose() {
    if (pending) return;
    reset();
    onClose();
  }

  // Reset when panel closes so the next open starts clean (new submission key).
  useEffect(() => {
    if (!open) reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset on close only
  }, [open]);

  // Keep single-warehouse default in sync when warehouse list changes while open.
  useEffect(() => {
    if (!open) return;
    if (eligibleWarehouses.length === 1) {
      setDefaultWarehouseId(eligibleWarehouses[0]!.id);
    }
  }, [open, eligibleWarehouses]);

  const warehouseRequired = !defaultWarehouseId;

  async function runPreview(
    file: File,
    sheet?: string,
    mapping?: InventoryColumnMapping,
    overrides?: {
      warehouseId?: string | null;
      mode?: InventoryImportDefaultMode;
    },
  ) {
    setPending(true);
    setError(null);
    const destinationId =
      overrides && "warehouseId" in overrides
        ? overrides.warehouseId
        : defaultWarehouseId;
    const modeForPreview = overrides?.mode ?? defaultMode;
    try {
      const result = await previewInventoryImport({
        file,
        storeId,
        defaultMode: modeForPreview,
        ...(sheet ? { sheetName: sheet } : {}),
        ...(mapping ? { mapping } : {}),
        ...(destinationId ? { defaultWarehouseId: destinationId } : {}),
      });
      if (!result.ok) {
        setError(result.error);
        setPhase("upload");
        return;
      }

      const data = result.data;
      setPreview(data);
      setCsvText(data.csvText ?? null);
      setSourceHeaders(data.headers);
      const nextMap = mapping ?? data.mapping;
      setColumns(nextMap);
      if (data.sheetNames?.length) {
        setSheetNames(data.sheetNames);
        setSheetName(data.sheetName ?? data.sheetNames[0] ?? "");
      }
      if (data.filename) setFilename(data.filename);

      // Prefer server-verified default when single eligible.
      if (data.warehouseContext?.defaultWarehouseId) {
        setDefaultWarehouseId(data.warehouseContext.defaultWarehouseId);
      }

      const missing = requiredInventoryFieldsMissing(nextMap, {
        warehouseRequired: !(
          data.warehouseContext?.defaultWarehouseText || defaultWarehouseId
        ),
      });
      if (missing.length > 0 || data.normalizeError) {
        setPhase("map");
      } else {
        setPhase("preview");
      }
    } finally {
      setPending(false);
    }
  }

  async function onFileChosen(file: File | null) {
    if (!file) return;
    setUploadFile(file);
    setFilename(file.name);
    setPhase("upload");
    // New file = new logical submission (even if content matches a prior import).
    submissionKeyRef.current = null;
    setReport(null);
    setDuplicateWarning(null);
    await runPreview(file);
  }

  // When required columns are filled on the map step, build preview automatically.
  useEffect(() => {
    if (phase !== "map" || !uploadFile) return;
    const missing = requiredInventoryFieldsMissing(columns, {
      warehouseRequired,
    });
    if (missing.length > 0) return;
    const key = JSON.stringify({ columns, defaultWarehouseId, defaultMode });
    if (autoPreviewKey.current === key) return;
    autoPreviewKey.current = key;
    void runPreview(uploadFile, sheetName || undefined, columns);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional preview trigger
  }, [columns, phase, uploadFile, sheetName, defaultWarehouseId, defaultMode]);

  function applyReport(next: InventoryImportReport) {
    setReport(next);
    setPhase("results");
    if (next.duplicateContentWarning) {
      setDuplicateWarning(
        `Similar import content was submitted earlier (batch ${next.duplicateContentWarning.previousBatchId.slice(0, 8)}… on ${new Date(next.duplicateContentWarning.previousCreatedAt).toLocaleString()}). This new import was still allowed.`,
      );
    } else {
      setDuplicateWarning(null);
    }
    if (next.expired) {
      setError(
        "This unfinished import expired after 30 days and can no longer resume. Already posted stock was not reversed.",
      );
    }
  }

  async function onCommit() {
    if (!csvText) {
      setError("Upload a file first.");
      return;
    }
    if (!submissionKeyRef.current) {
      submissionKeyRef.current = createInventoryImportSubmissionKey();
    }
    const submissionKey = submissionKeyRef.current;
    setPending(true);
    setError(null);
    try {
      const result = await commitInventoryImport({
        csvText,
        storeId,
        mapping: columns,
        defaultMode,
        submissionKey,
        ...(defaultWarehouseId ? { defaultWarehouseId } : {}),
      });
      if (!result.ok) {
        // Network loss: keep submissionKey so the user can retry the same batch.
        setError(result.error);
        if (result.report) applyReport(result.report);
        return;
      }
      applyReport(result.report);
      if (
        result.report.batchStatus === "COMPLETED" &&
        result.report.pending === 0
      ) {
        onComplete(summarizeReport(result.report));
      }
    } finally {
      setPending(false);
    }
  }

  async function onResume() {
    if (!report?.batchId) return;
    setPending(true);
    setError(null);
    try {
      const result = await resumeInventoryImport({
        storeId,
        batchId: report.batchId,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      applyReport(result.report);
      if (result.report.batchStatus === "COMPLETED") {
        onComplete(summarizeReport(result.report));
      }
    } finally {
      setPending(false);
    }
  }

  function updateColumn(
    field: keyof InventoryColumnMapping,
    value: string,
  ) {
    autoPreviewKey.current = "";
    setColumns((prev) => {
      const next = { ...prev };
      if (!value) delete next[field];
      else next[field] = value;
      return next;
    });
  }

  function changeSheet(nextSheet: string) {
    setSheetName(nextSheet);
    if (uploadFile) {
      void runPreview(uploadFile, nextSheet, columns);
    }
  }

  function changeDefaultWarehouse(nextId: string) {
    autoPreviewKey.current = "";
    const next = nextId || null;
    setDefaultWarehouseId(next);
    if (uploadFile) {
      void runPreview(uploadFile, sheetName || undefined, columns, {
        warehouseId: next,
      });
    }
  }

  function changeDefaultMode(mode: InventoryImportDefaultMode) {
    autoPreviewKey.current = "";
    setDefaultMode(mode);
    if (uploadFile) {
      void runPreview(uploadFile, sheetName || undefined, columns, { mode });
    }
  }

  const missingRequired = requiredInventoryFieldsMissing(columns, {
    warehouseRequired,
  });
  const canCommit =
    phase === "preview" &&
    Boolean(preview) &&
    !preview?.normalizeError &&
    !preview?.tooManyRows &&
    (preview?.duplicateKeys.length ?? 0) === 0 &&
    (preview?.sampleRows.length ?? 0) > 0;

  const canResume =
    phase === "results" &&
    Boolean(report) &&
    !report?.expired &&
    (report?.pending ?? 0) > 0;

  const selectedWarehouse =
    eligibleWarehouses.find((w) => w.id === defaultWarehouseId) ?? null;

  return {
    fileRef,
    defaultMode,
    setDefaultMode: changeDefaultMode,
    defaultWarehouseId,
    changeDefaultWarehouse,
    eligibleWarehouses,
    selectedWarehouse,
    warehouseRequired,
    pending,
    error,
    sourceHeaders,
    columns,
    preview,
    sheetNames,
    sheetName,
    phase,
    setPhase,
    filename,
    missingRequired,
    canCommit,
    canResume,
    report,
    duplicateWarning,
    handleClose,
    onFileChosen,
    onCommit,
    onResume,
    updateColumn,
    changeSheet,
    finishWithSummary: () => {
      if (report) {
        onComplete(summarizeReport(report));
        reset();
        onClose();
      }
    },
  };
}
