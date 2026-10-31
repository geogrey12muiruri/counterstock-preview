import type { Variants } from "framer-motion";

type ScrollCustom = {
  duration?: number;
};

/** Scroll-in variants used by marketing feature sections. */
export default function getScrollAnimation(): Variants {
  return {
    offscreen: {
      y: 150,
      opacity: 0,
    },
    onscreen: (custom: ScrollCustom = {}) => ({
      y: 0,
      opacity: 1,
      transition: {
        type: "spring",
        duration: custom.duration ?? 2,
      },
    }),
  };
}
