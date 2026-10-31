"use client";

import { useEffect, useRef, useState } from "react";
import {
  requiredInventoryFieldsMissing,
  type InventoryColumnMapping,
} from "@/lib/inventory/import-columns";
import {
  commitInventoryImport,
  previewInventoryImport,
  type InventoryImportDefaultMode,
  type InventoryImportPreviewResponse,
} from "@/lib/inventory/inventory-import-client";

export type InventoryImportPhase = "upload" | "map" | "preview";

type UseInventoryImportFlowArgs = {
  storeId: string;
  open: boolean;
  onComplete: (summary: string) => void;
  onClose: () => void;
};

export function useInventoryImportFlow({
  storeId,
  open,
  onComplete,
  onClose,
}: UseInventoryImportFlowArgs) {
  const fileRef = useRef<HTMLInputElement>(null);
  const autoPreviewKey = useRef("");

  const [defaultMode, setDefaultMode] =
    useState<InventoryImportDefaultMode>("opening");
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
    autoPreviewKey.current = "";
    if (fileRef.current) fileRef.current.value = "";
  }

  function handleClose() {
    if (pending) return;
    reset();
    onClose();
  }

  // Reset when panel closes so the next open starts clean.
  useEffect(() => {
    if (!open) reset();
  }, [open]);

  async function runPreview(
    file: File,
    sheet?: string,
    mapping?: InventoryColumnMapping,
  ) {
    setPending(true);
    setError(null);
    try {
      const result = await previewInventoryImport({
        file,
        storeId,
        defaultMode,
        ...(sheet ? { sheetName: sheet } : {}),
        ...(mapping ? { mapping } : {}),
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

      const missing = requiredInventoryFieldsMissing(nextMap);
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
    await runPreview(file);
  }

  // When required columns are filled on the map step, build preview automatically.
  useEffect(() => {
    if (phase !== "map" || !uploadFile) return;
    const missing = requiredInventoryFieldsMissing(columns);
    if (missing.length > 0) return;
    const key = JSON.stringify(columns);
    if (autoPreviewKey.current === key) return;
    autoPreviewKey.current = key;
    void runPreview(uploadFile, sheetName || undefined, columns);
  }, [columns, phase, uploadFile, sheetName]);

  async function onCommit() {
    if (!csvText) {
      setError("Upload a file first.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const result = await commitInventoryImport({
        csvText,
        storeId,
        mapping: columns,
        defaultMode,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const report = result.report;
      const summary = report
        ? `Import finished: ${report.succeeded} succeeded, ${report.failed} failed.`
        : "Import finished.";
      reset();
      onComplete(summary);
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

  const missingRequired = requiredInventoryFieldsMissing(columns);
  const canCommit =
    phase === "preview" &&
    Boolean(preview) &&
    !preview?.normalizeError &&
    !preview?.tooManyRows &&
    (preview?.duplicateKeys.length ?? 0) === 0 &&
    (preview?.sampleRows.length ?? 0) > 0;

  return {
    fileRef,
    defaultMode,
    setDefaultMode,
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
    handleClose,
    onFileChosen,
    onCommit,
    updateColumn,
    changeSheet,
  };
}
