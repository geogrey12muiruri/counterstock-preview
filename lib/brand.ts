/**
 * Product brand surface. Temporary working name — swap here when the
 * commercial name is final (UI, metadata, emails, and BrandMark read this).
 */
export const BRAND = {
  name: "Counterstock",
  tagline: "Sell and stock in one place",
  description:
    "Till, inventory, orders, and purchasing for small multi-shop retailers.",
  applicationName: "Counterstock",
  /** Mark asset under public/brand (also inlined in CounterstockMarkIcon). */
  markSrc: "/brand/counterstock-mark.svg",
  /**
   * Brand palette. Each colour has a job — treat these as semantic, not decorative.
   *   prussian : primary ground (hero, top bar, marks on light)
   *   ink      : closing sections, body text on paper
   *   paper    : page background
   *   slate    : secondary text, hairline data labels
   *   amber    : exceptions only — below par, in transit, primary action
   *   teal     : settled states only — counts match, nothing to chase
   */
  colors: {
    prussian: "#003153",
    prussianDeep: "#00223a",
    slate: "#4C6479",
    paper: "#F2F4F5",
    ink: "#1A1F24",
    amber: "#D98E3C",
    amberInk: "#8A4F10",
    teal: "#5C9E93",
    tealInk: "#2F6B60",
  },
} as const;
