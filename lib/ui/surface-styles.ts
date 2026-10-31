/**
 * Surface tokens — auth shell, brand mark, marketing.
 *
 * The marketing page is brand-fixed: white ground, palette colours used
 * semantically. Amber means "exception" (below par, short shipment, primary
 * action). Teal means "settled" (received, counts match). Prussian is the
 * primary ground for marks, headlines, and the closing panel.
 */

/* ── auth ─────────────────────────────────────────────────────────── */

/** Auth shell ground — near-black so the WebGL dot field reads clearly. */
export const AUTH_PAGE_BACKGROUND = "bg-black text-[#F2F4F5]";

/** Primary auth action — flat fill on dark card. */
export const AUTH_CTA_PRIMARY =
  "rounded-none border-transparent bg-[#ededed] font-medium text-black transition-colors hover:bg-white disabled:opacity-60";

/** Auth field — underline only; taller tap target on mobile. */
export const AUTH_FIELD =
  "h-12 w-full appearance-none rounded-none border-0 border-b border-[#3a3a3a] bg-transparent px-0 text-[0.9375rem] font-medium text-white caret-white placeholder:font-normal placeholder:text-[#8a8a8a] shadow-none outline-none ring-0 ring-offset-0 transition-[border-color] focus:border-[#6ac8c5] focus-visible:border-[#6ac8c5] focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0 md:h-11";
/* ── brand mark ───────────────────────────────────────────────────── */

export const BRAND_MARK_LOGO_BOX = "flex shrink-0 items-center";

export const BRAND_TAGLINE_CLASS = "-mt-0.5 text-xs leading-snug text-[#93A7B8]";

export const BRAND_TAGLINE_CLASS_LIGHT =
  "-mt-0.5 text-xs leading-snug text-[#4C6479]";

/* ── layout ───────────────────────────────────────────────────────── */

/** One gutter for every section so nothing drifts out of alignment. */
export const SHELL = "mx-auto w-full max-w-[1180px] px-[1.15rem] sm:px-8 lg:px-14";

export const SECTION_Y = "py-10 sm:py-14 lg:py-16";

/* ── type ───────────────────────────────────────────────────────────
 *
 * Fluid sizes follow Miriam Suzanne / Baseline CSS guidance:
 * - min & max in rem (user preference + zoom)
 * - preferred = rem + modest vw (viewport-aware without killing zoom)
 * - never use bare vw/cqi as the preferred font-size alone
 * - max ≤ ~2.5× min (WCAG 1.4.4)
 */

/** Hero display — ~30–44px at 16px rem; slope kept shallow for zoom. */
export const DISPLAY_1 =
  "text-[clamp(1.875rem,1.5rem+1.1vw,2.75rem)] font-extrabold leading-[1.05] tracking-[-0.04em]";

/** Section heading — ~22–28px; sits clearly under hero display. */
export const DISPLAY_2 =
  "text-[clamp(1.375rem,1.2rem+0.85vw,1.75rem)] font-bold leading-[1.1] tracking-[-0.035em]";

/** Quiet ribbon / sub-section title — ~18–24px. */
export const DISPLAY_3 =
  "text-[clamp(1.125rem,1.05rem+0.4vw,1.5rem)] font-semibold leading-[1.2] tracking-[-0.03em]";

/** Body lede on light surfaces. */
export const LEDE =
  "text-[clamp(1rem,0.95rem+0.2vw,1.125rem)] leading-[1.5] text-[#4C6479]";

/** Supporting copy on dark marketing surfaces (hero + sections). */
export const LEDE_ON_DARK =
  "max-w-[540px] text-[clamp(0.9375rem,0.9rem+0.15vw,1.0625rem)] font-normal leading-[1.5] tracking-normal text-[#B7C5CF]";

/** Small product-category label above marketing display type (rem, not px). */
export const EYEBROW =
  "text-[0.6875rem] font-semibold uppercase tracking-[0.08em]";

/** Tabular figures — real quantities only, never decoration. */
export const FIGURE = "font-mono tabular-nums";

export const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-[2.5px] focus-visible:ring-[#D98E3C] focus-visible:ring-offset-2";

/* ── buttons (pill, per the reference) ────────────────────────────── */

const BTN_BASE =
  "inline-flex items-center justify-center gap-1.5 rounded-full border font-semibold transition-colors";

export const BTN_PRIMARY = `${BTN_BASE} border-transparent bg-[#003153] text-white hover:bg-[#002744]`;
export const BTN_AMBER = `${BTN_BASE} border-transparent bg-[#D98E3C] text-[#241505] hover:bg-[#C67C2C]`;
export const BTN_OUTLINE = `${BTN_BASE} border-[#1A1F24]/10 bg-white text-[#1A1F24] hover:border-[#4C6479]`;
export const BTN_OUTLINE_ON_DARK = `${BTN_BASE} border-white/30 bg-transparent text-[#E8EDF2] hover:border-white/60`;

export const BTN_SM = "px-[1.15rem] py-2.5 text-sm";
export const BTN_LG = "px-6 py-3.5 text-[0.9375rem]";

/* ── cards ────────────────────────────────────────────────────────── */

export const CARD =
  "rounded-2xl border border-[#1A1F24]/10 bg-white p-4 shadow-[0_18px_44px_-22px_rgba(0,49,83,0.34)]";

export const CARD_SM =
  "rounded-2xl border border-[#1A1F24]/10 bg-white p-4 shadow-[0_8px_22px_-12px_rgba(0,49,83,0.28)]";

export const CARD_HEAD =
  "mb-3 flex items-center gap-2 text-[13px] font-medium text-[#4C6479]";