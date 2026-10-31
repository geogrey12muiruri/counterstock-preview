"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { parseCsv, toCsv } from "@/lib/catalogue/csv";
import type { ColumnMapping, ImportMapping } from "@/lib/catalogue/import-mapping";
import type {
  ImportReport,
  MappingProfile,
  PreviewResponse,
  ProductImportPhase,
} from "@/components/catalogue/product-import/types";

function downloadText(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Keeps each import request well under the serverless function time limit. */
const IMPORT_BATCH_ROWS = 25;

type UseProductImportFlowArgs = {
  storeId: string;
  canWrite: boolean;
  panelOpen: boolean;
  onImportComplete?: (report: ImportReport) => void;
  onPanelClose: () => void;
};

/**
 * Catalogue import workflow state + API calls.
 * Presentation stays in step components.
 */
export function useProductImportFlow({
  storeId,
  canWrite,
  panelOpen,
  onImportComplete,
  onPanelClose,
}: UseProductImportFlowArgs) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);

  const [phase, setPhase] = useState<ProductImportPhase>("upload");
  const [activate, setActivate] = useState(true);
  const [createMissingCategories, setCreateMissingCategories] = useState(true);
  const [enableForStore, setEnableForStore] = useState(true);
  const [useAi, setUseAi] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [importProgress, setImportProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [csvText, setCsvText] = useState<string | null>(null);
  const [sourceHeaders, setSourceHeaders] = useState<string[]>([]);
  const [columns, setColumns] = useState<ColumnMapping>({});
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [suggestSource, setSuggestSource] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [sheetName, setSheetName] = useState("");
  const [fileKind, setFileKind] = useState<"csv" | "spreadsheet" | null>(null);
  const [filename, setFilename] = useState<string | null>(null);

  const [profiles, setProfiles] = useState<MappingProfile[]>([]);
  const [profileName, setProfileName] = useState("");
  const [selectedProfileId, setSelectedProfileId] = useState("");

  useEffect(() => {
    if (!panelOpen || !canWrite) return;
    void (async () => {
      try {
        const res = await fetch(
          `/api/catalogue/import-profiles?storeId=${encodeURIComponent(storeId)}`,
        );
        const data = (await res.json()) as { profiles?: MappingProfile[] };
        if (res.ok && data.profiles) setProfiles(data.profiles);
      } catch {
        /* ignore */
      }
    })();
  }, [panelOpen, canWrite, storeId]);

  function resetWizard() {
    setPhase("upload");
    setUploadFile(null);
    setCsvText(null);
    setSourceHeaders([]);
    setColumns({});
    setPreview(null);
    setAiNote(null);
    setSuggestSource(null);
    setSheetNames([]);
    setSheetName("");
    setFileKind(null);
    setFilename(null);
    setProfileName("");
    setSelectedProfileId("");
    setError(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function closePanel() {
    if (pending) return;
    onPanelClose();
    resetWizard();
  }

  function applyPreviewData(
    data: PreviewResponse,
    opts?: { keepMapping?: boolean },
  ) {
    if (data.csvText) setCsvText(data.csvText);
    setSourceHeaders(data.headers);
    if (!opts?.keepMapping) setColumns(data.mapping.columns);
    setPreview(data);
    setAiNote(data.suggested.aiNote ?? null);
    setSuggestSource(data.suggested.source);
    if (data.sheetNames?.length) setSheetNames(data.sheetNames);
    if (data.sheetName) setSheetName(data.sheetName);
    if (data.kind) setFileKind(data.kind);
    if (data.filename) setFilename(data.filename);
  }

  async function previewUpload(
    file: File,
    opts?: { sheetName?: string; mapping?: ImportMapping },
  ) {
    setPending(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("storeId", storeId);
      form.set("useAi", opts?.mapping ? "false" : useAi ? "true" : "false");
      if (opts?.sheetName) form.set("sheetName", opts.sheetName);
      if (opts?.mapping) form.set("mapping", JSON.stringify(opts.mapping));

      const res = await fetch("/api/catalogue/products/import/preview", {
        method: "POST",
        body: form,
      });
      const data = (await res.json()) as PreviewResponse;
      if (!res.ok) {
        setError(data.error ?? "Could not read file.");
        setPhase("upload");
        return;
      }
      setUploadFile(file);
      setFilename(file.name);
      applyPreviewData(data, { keepMapping: Boolean(opts?.mapping) });

      const missing = data.suggested.requiredMissing ?? [];
      const mapping = opts?.mapping?.columns ?? data.mapping.columns;
      const nameMapped = Boolean(mapping.name);
      if (!nameMapped || missing.includes("name") || data.normalizeError) {
        setPhase("map");
      } else {
        setPhase("preview");
      }
    } catch {
      setError("Network error reading the file.");
      setPhase("upload");
    } finally {
      setPending(false);
    }
  }

  async function onRefreshPreview() {
    if (!csvText) return;
    const mapping: ImportMapping = { columns };
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/catalogue/products/import/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId,
          csvText,
          mapping,
          useAi: false,
          ...(sheetName ? { sheetName } : {}),
          ...(sheetNames.length ? { sheetNames } : {}),
          ...(fileKind ? { kind: fileKind } : {}),
        }),
      });
      const data = (await res.json()) as PreviewResponse;
      if (!res.ok) {
        setError(data.error ?? "Could not refresh preview.");
        return;
      }
      applyPreviewData(
        { ...data, csvText: data.csvText ?? csvText },
        { keepMapping: true },
      );
      if (data.normalizeError || !columns.name) setPhase("map");
      else setPhase("preview");
    } catch {
      setError("Network error refreshing preview.");
    } finally {
      setPending(false);
    }
  }

  async function importBatch(batchCsv: string): Promise<
    { ok: true; report: ImportReport } | { ok: false; error: string }
  > {
    let res: Response;
    try {
      res = await fetch("/api/catalogue/products/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          csvText: batchCsv,
          mapping: { columns },
          activate,
          createMissingCategories,
          storeId,
          enableForStore,
        }),
      });
    } catch {
      return { ok: false, error: "Network error during import." };
    }
    let data: { error?: string; report?: ImportReport } | null = null;
    try {
      data = (await res.json()) as { error?: string; report?: ImportReport };
    } catch {
      data = null;
    }
    if (!res.ok || !data?.report) {
      return {
        ok: false,
        error:
          data?.error ??
          (res.status === 504
            ? "The server took too long to respond."
            : `Import failed (HTTP ${res.status}).`),
      };
    }
    return { ok: true, report: data.report };
  }

  async function onImport() {
    if (!csvText) return;
    setPending(true);
    setError(null);
    setImportProgress(null);

    const { headers, rows } = parseCsv(csvText);
    const combined: ImportReport = {
      total: 0,
      succeeded: 0,
      failed: 0,
      skipped: 0,
      existing: 0,
      results: [],
    };
    let failure: string | null = null;

    try {
      for (let start = 0; start < rows.length; start += IMPORT_BATCH_ROWS) {
        setImportProgress({ done: start, total: rows.length });
        const batchRows = rows.slice(start, start + IMPORT_BATCH_ROWS);
        const result = await importBatch(toCsv(headers, batchRows));
        if (!result.ok) {
          failure =
            start === 0
              ? result.error
              : `${result.error} Rows ${start + 2}–${rows.length + 1} were not imported; rows before that were.`;
          break;
        }
        const r = result.report;
        combined.total += r.total;
        combined.succeeded += r.succeeded;
        combined.failed += r.failed;
        combined.skipped = (combined.skipped ?? 0) + (r.skipped ?? 0);
        combined.existing = (combined.existing ?? 0) + (r.existing ?? 0);
        combined.results.push(
          ...r.results.map((row) => ({ ...row, row: row.row + start })),
        );
      }

      if (combined.total === 0) {
        setError(failure ?? "Import failed.");
        return;
      }
      setReport(combined);
      setPhase("report");
      if (failure) setError(failure);
      onImportComplete?.(combined);
      router.refresh();
    } finally {
      setImportProgress(null);
      setPending(false);
    }
  }

  function downloadFailedRows() {
    if (!csvText || !report) return;
    const { headers, rows } = parseCsv(csvText);
    const failed = report.results.filter((r) => !r.ok);
    const outHeaders = [...headers, "import_error"];
    const outRows: Array<Record<string, string>> = [];
    for (const f of failed) {
      if (f.ok) continue;
      const idx = f.row - 2;
      const source = idx >= 0 && idx < rows.length ? rows[idx]! : {};
      outRows.push({
        ...Object.fromEntries(headers.map((h) => [h, source[h] ?? ""])),
        import_error: f.error,
      });
    }
    downloadText(
      "catalogue-import-failures.csv",
      toCsv(outHeaders, outRows),
      "text/csv;charset=utf-8",
    );
  }

  async function onSaveProfile() {
    const name = profileName.trim();
    if (!name) {
      setError("Enter a profile name to save.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/catalogue/import-profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId,
          name,
          mapping: { columns },
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        profile?: MappingProfile;
      };
      if (!res.ok) {
        setError(data.error ?? "Could not save profile.");
        return;
      }
      if (data.profile) {
        setProfiles((prev) => {
          const rest = prev.filter((p) => p.id !== data.profile!.id);
          return [data.profile!, ...rest];
        });
        setSelectedProfileId(data.profile.id);
      }
    } catch {
      setError("Network error saving profile.");
    } finally {
      setPending(false);
    }
  }

  function applyProfile(id: string) {
    setSelectedProfileId(id);
    const profile = profiles.find((p) => p.id === id);
    if (!profile) return;
    setColumns(profile.mapping.columns);
    setProfileName(profile.name);
  }

  function updateColumn(field: keyof ColumnMapping, value: string) {
    setColumns((prev) => ({
      ...prev,
      [field]: value === "" ? null : value,
    }));
  }

  function openPanelFresh() {
    setReport(null);
    setError(null);
    setPhase("upload");
  }

  function finishAndClose() {
    onPanelClose();
    resetWizard();
  }

  const importableRowCount = Math.max(
    (preview?.rowCount ?? 0) - (preview?.normalized?.blankNameRows ?? 0),
    0,
  );

  const canCommit =
    phase === "preview" &&
    Boolean(preview?.normalized) &&
    !preview?.normalizeError &&
    !preview?.tooManyRows &&
    importableRowCount > 0 &&
    Boolean(columns.name);

  return {
    fileRef,
    phase,
    setPhase,
    activate,
    setActivate,
    createMissingCategories,
    setCreateMissingCategories,
    enableForStore,
    setEnableForStore,
    useAi,
    setUseAi,
    showAdvanced,
    setShowAdvanced,
    pending,
    error,
    report,
    setReport,
    uploadFile,
    columns,
    aiNote,
    suggestSource,
    preview,
    sheetNames,
    sheetName,
    filename,
    sourceHeaders,
    profiles,
    profileName,
    setProfileName,
    selectedProfileId,
    importableRowCount,
    importProgress,
    canCommit,
    previewUpload,
    onRefreshPreview,
    onImport,
    downloadFailedRows,
    onSaveProfile,
    applyProfile,
    updateColumn,
    closePanel,
    resetWizard,
    openPanelFresh,
    finishAndClose,
  };
}
