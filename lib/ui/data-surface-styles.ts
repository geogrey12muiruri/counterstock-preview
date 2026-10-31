import { FOCUS_RING } from "@/lib/ui/app-shell-styles";

/**
 * Workspace data surfaces (Overview, Products, …). Colours use the shared
 * semantic theme tokens so table and status styling stays consistent with the
 * application shell.
 *
 * Tonal layers, darkest to lightest: chrome (sidebar/top bar) → page canvas →
 * section surface → table header band. Each step is ~2% lightness so sections
 * read as distinct without introducing contrast.
 *
 * Sections are size containers: their contents respond to the section's own
 * width (`@2xl:` etc.), not the viewport, because the sidebar takes a varying
 * share of the screen from `md` up.
 */
export const SURFACE =
  "@container overflow-hidden border-y border-border bg-surface-raised";

export const SURFACE_HEADER =
  "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pb-3 pt-4 @lg:px-5";

export const SURFACE_TOOLBAR = "px-4 pb-4 @lg:px-5";

export const SURFACE_FOOTER =
  "border-t border-border/70 px-4 py-3 @lg:px-5";

export const SURFACE_TITLE =
  "text-base font-semibold tracking-tight text-foreground";

export const SURFACE_COUNT =
  "ml-2 text-sm font-normal tabular-nums text-muted-foreground";

export const SURFACE_LINK =
  "inline-flex items-center gap-1 text-sm font-medium text-info transition hover:text-foreground";

/** Centered empty / no-results block inside a surface. */
export const SURFACE_EMPTY =
  "flex flex-col items-center gap-1 border-t border-border/70 px-4 py-10 text-center";

/**
 * Table presentation, shown once the section is wide enough for the essential
 * columns (`@2xl`, 42rem). `relative` contains absolutely positioned
 * descendants (`sr-only`) so they cannot widen the document.
 */
export const SURFACE_TABLE_FRAME =
  "relative hidden w-full overflow-x-auto @2xl:block";

/** Stacked-row presentation for narrow sections; mirrors the table's data. */
export const SURFACE_STACK = "divide-y divide-border/70 @2xl:hidden";

export const SURFACE_STACK_ITEM =
  "group block px-4 py-3.5 transition-colors hover:bg-surface-hover @lg:px-5";

/** Label/value trio inside a stacked row (e.g. On hand · Available · Reorder at). */
export const SURFACE_STACK_FACTS = "mt-3 grid grid-cols-3 gap-3";

export const SURFACE_STACK_FACT_LABEL =
  "block text-[11px] uppercase tracking-[0.08em] text-muted-foreground";

export const SURFACE_STACK_FACT_VALUE =
  "mt-0.5 block text-sm tabular-nums text-foreground";

export const SURFACE_TABLE = "w-full border-collapse text-left text-sm";

const EDGE_PADDING = "first:pl-4 last:pr-4 @lg:first:pl-5 @lg:last:pr-5";

export const SURFACE_TH = `whitespace-nowrap bg-surface-raised-strong px-3 py-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground ${EDGE_PADDING}`;

export const SURFACE_TH_NUM = `${SURFACE_TH} text-right`;

export const SURFACE_TD = `border-t border-border/70 px-3 py-3 align-middle text-foreground ${EDGE_PADDING}`;

export const SURFACE_TD_NUM = `${SURFACE_TD} text-right tabular-nums`;

export const SURFACE_TD_MUTED = `${SURFACE_TD} text-muted-foreground`;

export const SURFACE_ROW =
  "group transition-colors hover:bg-surface-hover [&:first-child>td]:border-t-0";

/** Primary record link inside a row (product name, order number, …). */
export const SURFACE_ROW_LINK =
  "font-medium text-foreground transition hover:text-primary";

/** Inputs and selects inside a section toolbar. */
export const SURFACE_CONTROL = `h-9 rounded-sm border border-border bg-surface-input text-sm text-foreground placeholder:text-muted-foreground ${FOCUS_RING}`;

/** Segmented view switch (All / Running low / …). */
export const SEGMENTED =
  "inline-flex h-9 shrink-0 rounded-sm border border-border p-0.5";

export const SEGMENTED_ITEM = `inline-flex items-center gap-1.5 whitespace-nowrap rounded-[3px] px-3 text-xs font-medium transition ${FOCUS_RING}`;

export const SEGMENTED_ITEM_ACTIVE = "bg-primary text-primary-foreground";

export const SEGMENTED_ITEM_IDLE = "text-muted-foreground hover:text-foreground";

export const TONE_BADGE =
  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border px-2 py-0.5 text-xs font-medium";

export const TONE = {
  amber: {
    text: "text-warning",
    badge: "border-warning/30 bg-warning/10 text-warning",
    dot: "bg-warning",
    bar: "bg-warning",
    glow: "ring-2 ring-warning/20",
  },
  teal: {
    text: "text-success",
    badge: "border-success/30 bg-success/10 text-success",
    dot: "bg-success",
    bar: "bg-success",
    glow: "ring-2 ring-success/20",
  },
  danger: {
    text: "text-danger",
    badge: "border-danger/30 bg-danger/10 text-danger",
    dot: "bg-danger",
    bar: "bg-danger",
    glow: "ring-2 ring-danger/20",
  },
  prussian: {
    text: "text-info",
    badge: "border-info/30 bg-info/10 text-info",
    dot: "bg-info",
    bar: "bg-info",
    glow: "ring-2 ring-info/20",
  },
  neutral: {
    text: "text-muted-foreground",
    badge: "border-border bg-surface-muted text-muted-foreground",
    dot: "bg-muted-foreground/70",
    bar: "bg-muted-foreground/70",
    glow: "ring-2 ring-border/50",
  },
} as const;

export type Tone = keyof typeof TONE;

/** Amber brand call to action (page-level primary action). */
export const BRAND_ACTION =
  `inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-sm bg-primary px-3 text-sm font-medium text-primary-foreground transition hover:bg-primary-hover active:bg-primary-active disabled:opacity-60 ${FOCUS_RING}`;

/** Quiet companion to `BRAND_ACTION` (secondary page-level action). */
export const BRAND_ACTION_QUIET =
  `inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-sm border border-border px-3 text-sm font-medium text-foreground transition hover:bg-surface-hover aria-expanded:bg-surface-hover disabled:opacity-60 ${FOCUS_RING}`;
