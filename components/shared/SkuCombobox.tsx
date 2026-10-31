"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import {
  compactSearchText,
  normalizeSearchText,
  tokenizeInventoryQuery,
} from "@/lib/inventory/inventory-search";
import { DATA_TD_MUTED, FIELD_INPUT } from "@/lib/ui/app-shell-styles";
import { cn } from "@/lib/utils";

export type SkuOption = {
  id: string;
  code: string;
  name: string;
  /** Available at the active warehouse (on hand − reserved). */
  available?: number;
};

type SkuComboboxProps = {
  options: SkuOption[];
  value: string;
  onChange: (skuId: string) => void;
  disabled?: boolean;
  id?: string;
  placeholder?: string;
  /** Exclude SKUs already used on other lines */
  excludeIds?: string[];
  required?: boolean;
  /** When true, hide options with available === 0 (still keeps the selected value). */
  inStockOnly?: boolean;
};

const MAX_RESULTS = 40;

function labelFor(opt: SkuOption) {
  return `${opt.code} — ${opt.name}`;
}

function scoreSku(opt: SkuOption, q: string): number {
  const tokens = tokenizeInventoryQuery(q);
  if (tokens.length === 0) return 0;

  const sku = normalizeSearchText(opt.code);
  const name = normalizeSearchText(opt.name);
  const skuCompact = compactSearchText(opt.code);
  let score = 0;

  for (const token of tokens) {
    const t = normalizeSearchText(token);
    const tc = compactSearchText(token);
    if (!t) continue;

    if (sku === t || skuCompact === tc) score += 100;
    else if (sku.startsWith(t) || skuCompact.startsWith(tc)) score += 60;
    else if (sku.includes(t) || skuCompact.includes(tc)) score += 35;

    if (name === t) score += 50;
    else if (name.startsWith(t)) score += 30;
    else if (name.includes(t)) score += 15;
  }

  return score;
}

function matchesSku(opt: SkuOption, q: string): boolean {
  const tokens = tokenizeInventoryQuery(q);
  if (tokens.length === 0) return true;
  return tokens.every((token) => {
    const t = normalizeSearchText(token);
    const tc = compactSearchText(token);
    const sku = normalizeSearchText(opt.code);
    const name = normalizeSearchText(opt.name);
    const skuCompact = compactSearchText(opt.code);
    return (
      sku.includes(t) ||
      name.includes(t) ||
      (tc.length > 0 && skuCompact.includes(tc))
    );
  });
}

/**
 * Type-to-search SKU picker for large catalogues (orders / transfers).
 * Dropdown is portaled so side panels cannot clip results.
 */
export function SkuCombobox({
  options,
  value,
  onChange,
  disabled = false,
  id,
  placeholder = "Type product name or SKU…",
  excludeIds = [],
  required = false,
  inStockOnly = false,
}: SkuComboboxProps) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  const selected = useMemo(
    () => options.find((o) => o.id === value) ?? null,
    [options, value],
  );

  const available = useMemo(() => {
    const excluded = new Set(excludeIds.filter((id) => id && id !== value));
    return options.filter((o) => {
      if (excluded.has(o.id)) return false;
      if (inStockOnly && o.id !== value) {
        const qty = o.available;
        if (typeof qty === "number" && qty <= 0) return false;
      }
      return true;
    });
  }, [options, excludeIds, value, inStockOnly]);

  const filtered = useMemo(() => {
    const q = query.trim();
    const pool = q
      ? available
          .filter((o) => matchesSku(o, q))
          .map((o) => ({ o, score: scoreSku(o, q) }))
          .sort((a, b) => {
            const availDiff =
              (b.o.available ?? -1) - (a.o.available ?? -1);
            if (!q && availDiff !== 0) return availDiff;
            return (
              b.score - a.score ||
              availDiff ||
              a.o.code.localeCompare(b.o.code, undefined, {
                sensitivity: "base",
              })
            );
          })
          .map((x) => x.o)
      : [...available].sort((a, b) => {
          const availDiff = (b.available ?? -1) - (a.available ?? -1);
          if (availDiff !== 0) return availDiff;
          return a.code.localeCompare(b.code, undefined, {
            sensitivity: "base",
          });
        });
    return pool.slice(0, MAX_RESULTS);
  }, [available, query]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    setHighlight(0);
  }, [query, open]);

  useLayoutEffect(() => {
    if (!open || !inputRef.current) {
      setCoords(null);
      return;
    }
    function place() {
      const el = inputRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const width = Math.max(rect.width, 280);
      const left = Math.min(
        Math.max(8, rect.left),
        window.innerWidth - width - 8,
      );
      setCoords({
        top: rect.bottom + 4,
        left,
        width,
      });
    }
    place();
    const raf = requestAnimationFrame(place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, filtered.length]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (
        rootRef.current?.contains(target) ||
        listRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
      setQuery("");
    }
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        setQuery("");
        inputRef.current?.blur();
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function selectOption(opt: SkuOption) {
    onChange(opt.id);
    setQuery("");
    setOpen(false);
    inputRef.current?.blur();
  }

  function onInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (!open && (event.key === "ArrowDown" || event.key === "Enter")) {
      setOpen(true);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlight((h) => Math.min(h + 1, Math.max(filtered.length - 1, 0)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const pick = filtered[highlight];
      if (pick) selectOption(pick);
    }
  }

  const displayValue = open
    ? query
    : selected
      ? labelFor(selected)
      : "";

  return (
    <div ref={rootRef} className="relative min-w-0">
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          open && filtered[highlight]
            ? `${listId}-opt-${filtered[highlight]!.id}`
            : undefined
        }
        className={cn(FIELD_INPUT, "w-full")}
        value={displayValue}
        disabled={disabled}
        required={required && !value}
        placeholder={placeholder}
        autoComplete="off"
        onFocus={() => {
          setOpen(true);
          setQuery("");
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          if (value) onChange("");
        }}
        onKeyDown={onInputKeyDown}
      />
      {/* Keep a hidden input so native form required still sees the id */}
      <input type="hidden" value={value} readOnly />

      {mounted && open && coords
        ? createPortal(
            <div
              ref={listRef}
              id={listId}
              role="listbox"
              style={{
                position: "fixed",
                top: coords.top,
                left: coords.left,
                width: coords.width,
              }}
              className="z-[90] max-h-64 overflow-y-auto border border-border bg-background py-1 shadow-lg"
            >
              {filtered.length === 0 ? (
                <p className={`px-3 py-2 text-sm ${DATA_TD_MUTED}`}>
                  {inStockOnly && query.trim() === ""
                    ? "No stock available at this warehouse."
                    : `No products match “${query.trim() || "…"}”.`}
                </p>
              ) : (
                filtered.map((opt, index) => {
                  const active = index === highlight;
                  const avail =
                    typeof opt.available === "number" ? opt.available : null;
                  return (
                    <button
                      key={opt.id}
                      id={`${listId}-opt-${opt.id}`}
                      type="button"
                      role="option"
                      aria-selected={opt.id === value}
                      className={cn(
                        "flex w-full items-start justify-between gap-3 px-3 py-2 text-left text-sm transition",
                        active ? "bg-muted" : "hover:bg-muted/70",
                        avail === 0 ? "opacity-60" : "",
                      )}
                      onMouseEnter={() => setHighlight(index)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        selectOption(opt);
                      }}
                    >
                      <span className="min-w-0 flex flex-col gap-0.5">
                        <span className="font-mono text-xs text-muted-foreground">
                          {opt.code}
                        </span>
                        <span className="truncate text-foreground">
                          {opt.name}
                        </span>
                      </span>
                      {avail != null ? (
                        <span
                          className={cn(
                            "shrink-0 text-xs tabular-nums",
                            avail > 0
                              ? "text-muted-foreground"
                              : "text-danger",
                          )}
                        >
                          {avail} avail
                        </span>
                      ) : null}
                    </button>
                  );
                })
              )}
              {available.length > MAX_RESULTS && query.trim() === "" ? (
                <p className={`border-t border-border px-3 py-1.5 text-xs ${DATA_TD_MUTED}`}>
                  Showing {MAX_RESULTS} of {available.length} — type to narrow.
                </p>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
