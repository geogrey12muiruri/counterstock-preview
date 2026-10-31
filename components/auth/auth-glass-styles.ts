/**
 * Auth form tokens — ink ground, flat CTA, underline fields.
 * Shared by register, login, and store-creation forms.
 */

import { AUTH_CTA_PRIMARY, AUTH_FIELD } from "@/lib/ui/surface-styles";

export const AUTH_FORM_FIELD = AUTH_FIELD;

export const AUTH_SUBMIT_BUTTON = [
  "focus-visible:outline-none focus-visible:ring-[2.5px] focus-visible:ring-[#D98E3C] focus-visible:ring-offset-2",
  "inline-flex h-12 w-full items-center justify-center rounded-none text-sm md:h-10",
  AUTH_CTA_PRIMARY,
].join(" ");

/** Page title under the brand mark — the single headline on every auth screen. */
export const AUTH_HEADING =
  "text-2xl font-semibold leading-tight tracking-[-0.03em] text-white md:text-[1.625rem]";

export const AUTH_SUBHEADING =
  "text-[0.875rem] leading-5 text-[#888] md:text-[0.8125rem]";

/**
 * Auth brand mark — inline/left on mobile (app chrome),
 * centered inside the desktop card. Kept compact so the page heading below it
 * is the only headline.
 */
const AUTH_CARD_BRAND_MARK =
  "mb-7 self-start [&_img]:h-9 md:mb-6 md:self-center md:[&_img]:h-10";

/**
 * Bottom-sheet layout variant: large and centred in the open area above the
 * sheet on mobile, identical to AUTH_CARD_BRAND_MARK on md+.
 */
export const AUTH_SHEET_BRAND_MARK = [
  AUTH_CARD_BRAND_MARK,
  "max-md:mb-0 max-md:self-center max-md:[&_img]:h-14",
].join(" ");
