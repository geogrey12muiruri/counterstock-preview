"use client";

import {
  CANONICAL_FIELD_META,
  PRODUCT_CSV_HEADERS,
  type ColumnMapping,
} from "@/lib/catalogue/import-mapping";
import { BTN_GHOST, FIELD_INPUT, FIELD_LABEL } from "@/lib/ui/app-shell-styles";
import type { MappingProfile } from "@/components/catalogue/product-import/types";

type ProductImportMappingStepProps = {
  sourceHeaders: string[];
  columns: ColumnMapping;
  pending: boolean;
  suggestSource: string | null;
  aiNote: string | null;
  normalizeError: string | null;
  showAdvanced: boolean;
  profiles: MappingProfile[];
  selectedProfileId: string;
  profileName: string;
  onProfileNameChange: (value: string) => void;
  onApplyProfile: (id: string) => void;
  onSaveProfile: () => void;
  onColumnChange: (field: keyof ColumnMapping, value: string) => void;
};

export function ProductImportMappingStep({
  sourceHeaders,
  columns,
  pending,
  suggestSource,
  aiNote,
  normalizeError,
  showAdvanced,
  profiles,
  selectedProfileId,
  profileName,
  onProfileNameChange,
  onApplyProfile,
  onSaveProfile,
  onColumnChange,
}: ProductImportMappingStepProps) {
  return (
    <div className="space-y-3 rounded-md border border-warning/30 bg-warning/5 p-3">
      <p className="text-sm font-medium text-foreground">Match your columns</p>
      <p className="text-sm text-muted-foreground">
        Your headers didn&apos;t fully match the catalogue template. Map at
        least <strong>Name</strong>, then continue to preview. Include a{" "}
        <strong>SKU</strong> column when possible to avoid duplicate products.
      </p>
      {sourceHeaders.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          Columns in your file:{" "}
          <span className="text-foreground/80">{sourceHeaders.join(", ")}</span>
        </p>
      ) : null}
      {!columns.name ? (
        <p className="text-xs font-medium text-warning">
          Choose which column holds the product name to continue.
        </p>
      ) : null}
      {normalizeError ? (
        <p className="text-xs text-danger">{normalizeError}</p>
      ) : null}
      {suggestSource ? (
        <p className="text-xs text-muted-foreground">
          {suggestSource === "ai+heuristic"
            ? "Suggested with AI"
            : "Suggested automatically"}
          {aiNote ? ` — ${aiNote}` : ""}
        </p>
      ) : null}

      {showAdvanced || profiles.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          <select
            className={FIELD_INPUT}
            value={selectedProfileId}
            disabled={pending}
            onChange={(e) => onApplyProfile(e.target.value)}
          >
            <option value="">Mapping profile…</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      <div className="grid gap-3">
        {PRODUCT_CSV_HEADERS.map((field) => (
          <label key={field} className="space-y-1 text-sm">
            <span className={FIELD_LABEL}>
              {CANONICAL_FIELD_META[field].label}
              {CANONICAL_FIELD_META[field].required ? " *" : ""}
            </span>
            <select
              className={FIELD_INPUT}
              value={columns[field] ?? ""}
              disabled={pending}
              onChange={(e) => onColumnChange(field, e.target.value)}
            >
              <option value="">— skip —</option>
              {sourceHeaders.map((h, hi) => (
                <option key={`${hi}:${h}`} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 border-t border-border pt-3">
        <input
          className={FIELD_INPUT}
          value={profileName}
          disabled={pending}
          placeholder="Save mapping as…"
          onChange={(e) => onProfileNameChange(e.target.value)}
        />
        <button
          type="button"
          className={BTN_GHOST}
          disabled={pending}
          onClick={onSaveProfile}
        >
          Save profile
        </button>
      </div>
    </div>
  );
}
