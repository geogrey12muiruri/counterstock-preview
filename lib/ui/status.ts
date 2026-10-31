/**
 * Centralized status → semantic presentation (Feature 5 · Phase 3).
 * Domain terminology is preserved; visuals resolve here — not in page components.
 */

export type StatusSemantic =
  | "neutral"
  | "info"
  | "warning"
  | "success"
  | "danger";

export type StatusPresentation = {
  /** Human-readable label shown in the badge */
  label: string;
  semantic: StatusSemantic;
  /** Tailwind classes for StatusBadge chrome */
  className: string;
};

const SEMANTIC_CLASS: Record<StatusSemantic, string> = {
  neutral:
    "border-border bg-muted/40 text-muted-foreground",
  info: "border-info/30 bg-info/10 text-info",
  warning: "border-warning/30 bg-warning/10 text-warning",
  success: "border-success/30 bg-success/10 text-success",
  danger: "border-danger/30 bg-danger/10 text-danger",
};

function present(label: string, semantic: StatusSemantic): StatusPresentation {
  return {
    label,
    semantic,
    className: SEMANTIC_CLASS[semantic],
  };
}

/** Normalize keys for lookup (trim + case variants). */
function key(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "_");
}

/**
 * Resolve presentation for any known BKG Stock status string.
 * Unknown values fall back to Neutral with the raw string as label.
 */
export function resolveStatus(raw: string): StatusPresentation {
  const k = key(raw);

  // Inventory stock health
  if (k === "OK") return present("OK", "success");
  if (k === "LOW") return present("Low", "warning");
  if (k === "ZERO") return present("Zero", "danger");

  // Sales / purchase / transfer document statuses
  if (k === "DRAFT") return present("Draft", "neutral");
  if (k === "CONFIRMED") return present("Confirmed", "info");
  if (k === "FULFILLED") return present("Fulfilled", "success");
  if (k === "ORDERED") return present("Ordered", "info");
  if (k === "PARTIALLY_RECEIVED" || k === "PARTIALLYRECEIVED") {
    return present("Partially received", "warning");
  }
  if (k === "RECEIVED") return present("Received", "success");
  if (k === "IN_TRANSIT" || k === "INTRANSIT") {
    return present("In transit", "info");
  }
  if (k === "COMPLETED") return present("Completed", "success");
  if (k === "CANCELLED" || k === "CANCELED") {
    return present("Cancelled", "danger");
  }

  // Entity lifecycle (product / category / supplier / customer / warehouse)
  if (k === "ACTIVE") return present("Active", "success");
  if (k === "INACTIVE") return present("Inactive", "warning");
  if (k === "DISCONTINUED") return present("Discontinued", "danger");
  if (k === "ARCHIVED") return present("Archived", "neutral");

  // Already-humanized / lowercase labels
  const lower = raw.trim().toLowerCase();
  if (lower === "ok") return present("OK", "success");
  if (lower === "low") return present("Low", "warning");
  if (lower === "zero") return present("Zero", "danger");
  if (lower === "draft") return present("Draft", "neutral");
  if (lower === "active") return present("Active", "success");
  if (lower === "inactive") return present("Inactive", "warning");
  if (lower === "discontinued") return present("Discontinued", "danger");
  if (lower === "archived") return present("Archived", "neutral");
  if (lower === "partially received") {
    return present("Partially received", "warning");
  }
  if (lower === "in transit") return present("In transit", "info");

  return present(raw.trim() || "Unknown", "neutral");
}

export function statusSemantic(raw: string): StatusSemantic {
  return resolveStatus(raw).semantic;
}

export function statusLabel(raw: string): string {
  return resolveStatus(raw).label;
}
