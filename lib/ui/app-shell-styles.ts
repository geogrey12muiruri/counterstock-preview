/**
 * Dark operational shell styles — sharp edges, border-led, no card chrome.
 * Consumes Feature 5 Phase 3 design tokens from `app/globals.css`.
 */

/** Canonical focus — cinnamon-based `--focus-ring` (retires auth amber). */
export const FOCUS_RING =
  "outline-none focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-0";

/** Pair with `data-app-shell` on the element — globals.css paints the document canvas from it. */
export const APP_SHELL_ROOT =
  "dark flex h-dvh max-h-dvh flex-col overflow-hidden bg-background text-foreground md:flex-row";

/** Compact operational sidebar — design-system width `md:w-56`. */
export const APP_SIDEBAR =
  "scrollbar-none hidden h-full w-56 shrink-0 flex-col overflow-hidden border-r border-border bg-surface-sidebar md:flex";

/** Shared with the main column's top bar so both bottom borders form one line. */
const APP_CHROME_BAND = "h-16 shrink-0 border-b border-border";

/** Brand band — same height as `APP_TOP_BAR`. */
export const APP_SIDEBAR_BRAND = `${APP_CHROME_BAND} flex items-center px-3`;

/**
 * Content column width + side gutter. Shared by the top bar's inner row and the
 * page body so their left/right edges line up at every width.
 */
const APP_CONTENT_FRAME = "mx-auto w-full max-w-[96rem] px-4 sm:px-6 lg:px-8";

/** Desktop top bar — full-bleed band; contents sit in `APP_TOP_BAR_INNER`. */
export const APP_TOP_BAR = `${APP_CHROME_BAND} relative z-30 hidden bg-surface-sidebar md:flex`;

export const APP_TOP_BAR_INNER = `${APP_CONTENT_FRAME} flex min-w-0 items-center gap-3`;

/** Positioned cluster that header popovers anchor to (`HeaderPopover` uses left-0/right-0). */
export const APP_HEADER_CLUSTER = "relative flex min-w-0 items-center";

/** Scrollable nav column — restrained domain spacing. */
export const APP_SIDEBAR_NAV =
  "scrollbar-none flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2.5 py-3";

/** Overview / unlabeled primary destinations — flush, no panel chrome. */
export const APP_NAV_GROUP = "flex flex-col gap-0.5";

/**
 * Labeled domain groups — border-led sectioning only (no decorative panels).
 */
export const APP_NAV_GROUP_SECTION = "flex flex-col gap-0.5";

/** Domain section title — muted caps, not clickable. */
export const APP_NAV_GROUP_LABEL =
  "px-2.5 pb-1 pt-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground first:pt-0";

export const APP_NAV_LINK = `flex min-h-9 items-center gap-2.5 rounded-sm border border-transparent border-l-2 px-2.5 py-1.5 text-sm text-muted-foreground transition-[background-color,border-color,color] duration-150 hover:bg-surface-hover hover:text-foreground ${FOCUS_RING}`;

export const APP_NAV_LINK_ACTIVE =
  "border-border border-l-primary bg-surface-selected font-medium text-foreground";

/**
 * Bottom chrome: operating context first, then quieter account controls.
 * Border-led — not a card.
 */
export const APP_SIDEBAR_FOOTER =
  "mt-auto flex shrink-0 flex-col border-t border-border";

export const APP_SIDEBAR_CONTEXT =
  "flex flex-col gap-2 border-l-2 border-l-primary px-3 py-2.5";

export const APP_SIDEBAR_ACCOUNT =
  "flex flex-col gap-1 border-t border-border/80 px-3 py-3";

/** Mobile top chrome — menu, brand, then account controls. Only the brand may shrink. */
export const APP_MOBILE_HEADER =
  "relative z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-surface-sidebar px-3 md:hidden";

export const APP_MOBILE_NAV_PANEL =
  "scrollbar-none max-h-[min(70dvh,32rem)] overflow-y-auto border-b border-border bg-surface-sidebar px-2 py-3 md:hidden";

export const APP_MAIN =
  "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-page";

export const APP_MAIN_INNER = `${APP_CONTENT_FRAME} flex h-full min-h-0 flex-1 flex-col`;

export const PAGE_HEADER =
  "flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between";

export const PAGE_TITLE =
  "text-xl font-semibold tracking-tight text-foreground sm:text-2xl";

export const PAGE_DESCRIPTION = "mt-1 max-w-2xl text-sm text-muted-foreground";
/**
 * Horizontal scroll without creating a vertical scrollport (keeps thead sticky).
 * `relative` makes this the containing block for absolutely positioned
 * descendants (e.g. `sr-only` labels) so they are clipped here instead of
 * widening the document.
 */
export const DATA_TABLE_WRAP =
  "scrollbar-none relative w-full overflow-x-auto overflow-y-clip";

export const DATA_TABLE =
  "w-full min-w-[40rem] border-collapse text-left text-sm";

export const DATA_TH =
  "sticky top-0 z-[1] border-b border-border bg-surface-page px-3 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground shadow-[inset_0_-1px_0_0_var(--border)]";

export const DATA_TD =
  "border-b border-border px-3 py-2.5 align-middle text-foreground";

export const DATA_TD_MUTED = "text-muted-foreground";

/** Numeric cells — tabular figures, right-aligned (Phase 3 foundation). */
export const DATA_TD_NUMERIC =
  "border-b border-border px-3 py-2.5 align-middle text-right font-medium tabular-nums text-foreground";

export const DATA_TH_NUMERIC =
  "sticky top-0 z-[1] border-b border-border bg-surface-page px-3 py-2 text-right text-xs font-medium uppercase tracking-wide text-muted-foreground shadow-[inset_0_-1px_0_0_var(--border)]";

export const DATA_ROW_ACTIONS = "flex flex-wrap items-center justify-end gap-2";

export const BTN_PRIMARY = `inline-flex h-9 items-center justify-center rounded-sm bg-primary px-3 text-sm font-medium text-primary-foreground transition hover:bg-primary-hover active:bg-primary-active disabled:opacity-60 ${FOCUS_RING}`;

export const BTN_GHOST = `inline-flex h-8 items-center justify-center rounded-sm border border-border bg-transparent px-2.5 text-xs font-medium text-foreground transition hover:bg-surface-hover disabled:opacity-60 ${FOCUS_RING}`;

export const BTN_DANGER = `inline-flex h-8 items-center justify-center rounded-sm border border-border-destructive bg-transparent px-2.5 text-xs font-medium text-danger transition hover:bg-danger/10 disabled:opacity-60 ${FOCUS_RING}`;

/** Icon-only control — min 32px, prefer 36px; always pair with aria-label. */
export const BTN_ICON = `inline-flex size-9 shrink-0 items-center justify-center rounded-sm border border-border bg-transparent text-foreground transition hover:bg-surface-hover disabled:opacity-60 ${FOCUS_RING}`;

export const BTN_SIDEBAR_LINK = `flex min-h-8 items-center justify-between rounded-sm border border-border/80 bg-surface-hover/35 px-2.5 text-left text-xs font-medium text-foreground transition hover:border-primary/50 hover:bg-surface-hover ${FOCUS_RING}`;

export const BTN_SIDEBAR_LINK_MUTED = `flex min-h-8 items-center rounded-sm px-2.5 text-left text-xs font-medium text-muted-foreground transition hover:bg-surface-hover hover:text-foreground ${FOCUS_RING}`;

export const FIELD_INPUT = `h-9 w-full rounded-sm border border-border bg-surface-input px-3 text-sm text-foreground placeholder:text-muted-foreground disabled:opacity-60 ${FOCUS_RING}`;

export const FIELD_INPUT_INVALID = `h-9 w-full rounded-sm border border-border-destructive bg-surface-input px-3 text-sm text-foreground placeholder:text-muted-foreground disabled:opacity-60 ${FOCUS_RING}`;

export const FIELD_LABEL = "text-xs font-medium text-muted-foreground";

export const CREATE_STRIP = "mt-6 border-t border-border pt-6";

/** Active row while a side-panel editor is open for that entity. */
export const DATA_ROW_ACTIVE = "bg-surface-selected";

export const FORM_SIDE_PANEL_BACKDROP =
  "fixed inset-0 z-50 bg-surface-overlay backdrop-blur-[1px]";

/** Portaled to document.body — must carry `.dark` (AppShell dark does not wrap portals). */
export const FORM_SIDE_PANEL =
  "dark fixed inset-y-0 right-0 z-50 flex w-full max-w-lg flex-col border-l border-border bg-background text-foreground shadow-xl";

export const FORM_SIDE_PANEL_HEADER =
  "flex shrink-0 items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-5";

export const FORM_SIDE_PANEL_BODY =
  "scrollbar-none min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5";

export const FORM_SIDE_PANEL_FOOTER =
  "flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3 sm:px-5";

/** Tabular numerals utility for money/qty outside table cells. */
export const NUMERIC = "font-medium tabular-nums";
