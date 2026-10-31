"use client";

import { motion } from "framer-motion";
import Image from "next/image";
import { CounterstockMarkIcon } from "@/components/brand/CounterstockMarkIcon";
import { BRAND } from "@/lib/brand";
import {
  DISPLAY_1,
  DISPLAY_3,
  EYEBROW,
  LEDE_ON_DARK,
} from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

const CAPABILITIES = [
  "Live inventory",
  "Multi-location",
  "Purchasing",
  "Orders",
] as const;

const fadeIn = {
  hidden: { opacity: 0, y: 16 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: "easeOut" as const },
  },
};

const staggerContainer = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.08, delayChildren: 0.1 },
  },
};

/**
 * Left-column auth hero — simple text (login) or image + messaging (register).
 */
export function AuthHeroPanel({
  imageSrc,
  imageAlt = "Inventory and logistics illustration",
}: {
  imageSrc?: string;
  imageAlt?: string;
}) {
  if (imageSrc) {
    return (
      <section
        className="relative hidden min-h-[28rem] flex-col justify-center overflow-hidden lg:flex"
        aria-label={BRAND.name}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.035]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.1) 1px, transparent 1px)",
            backgroundSize: "32px 32px",
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 top-[-20%] h-[24rem] w-[24rem] rounded-full bg-[#5C9E93]/[0.07] blur-[100px]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -left-12 bottom-[-10%] h-[20rem] w-[20rem] rounded-full bg-[#D98E3C]/[0.05] blur-[90px]"
        />

        <div className="relative z-10 mx-auto w-full max-w-lg">
          <motion.div
            variants={staggerContainer}
            initial="hidden"
            animate="visible"
          >
            <motion.p
              className={cn(EYEBROW, "mb-4 tracking-[0.16em] text-[#6ac8c5]")}
              variants={fadeIn}
            >
              Inventory · Purchasing · Operations
            </motion.p>

            <motion.h2
              className={cn(DISPLAY_1, "text-white")}
              variants={fadeIn}
            >
              Know your stock.
              <br />
              Run your business.
            </motion.h2>

            <motion.div variants={fadeIn}>
              <Image
                src={imageSrc}
                alt={imageAlt}
                width={848}
                height={864}
                priority
                className="mt-6 h-auto w-full object-contain"
                sizes="(min-width: 1024px) 28rem, 100vw"
              />
            </motion.div>

            <motion.p
              className={cn(LEDE_ON_DARK, "mt-6 max-w-lg")}
              variants={fadeIn}
            >
              One system for inventory, purchasing, warehouses, and orders — so
              your team always knows what you have, where it is, and what happens
              next.
            </motion.p>

            <motion.ul
              className="mt-7 flex flex-nowrap items-center gap-x-4 overflow-x-auto text-xs font-semibold uppercase tracking-[0.14em] text-[#93A7B8]"
              aria-label="Core capabilities"
              variants={fadeIn}
            >
              {CAPABILITIES.map((capability, index) => (
                <li key={capability} className="flex shrink-0 items-center gap-4">
                  {index > 0 ? (
                    <span aria-hidden className="text-white/25">
                      ·
                    </span>
                  ) : null}
                  {capability}
                </li>
              ))}
            </motion.ul>
          </motion.div>
        </div>
      </section>
    );
  }

  return (
    <section
      className="relative hidden min-h-[28rem] flex-col justify-center overflow-hidden lg:flex"
      aria-label={BRAND.name}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.025]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.1) 1px, transparent 1px)",
          backgroundSize: "32px 32px",
        }}
      />

      <motion.div
        className="relative z-10 mx-auto w-full max-w-2xl"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.6, ease: "easeOut" }}
      >
        <p className={cn(EYEBROW, "mb-4 tracking-[0.16em] text-[#6ac8c5]")}>
          Inventory · Purchasing · Operations
        </p>

        <CounterstockMarkIcon
          title={BRAND.name}
          className="mb-5 h-14 w-auto"
        />
        <p className={cn(DISPLAY_3, "text-[#F2F4F5]")}>{BRAND.name}</p>

        <h2 className={cn(DISPLAY_1, "mt-3 text-white")}>
          Know your stock.
          <br />
          Run your business.
        </h2>

        <p className={cn(LEDE_ON_DARK, "mt-5 max-w-lg")}>
          One system for inventory, purchasing, warehouses, and orders — so your
          team always knows what you have, where it is, and what happens next.
        </p>

        <ul
          className="mt-8 flex flex-nowrap items-center gap-x-4 overflow-x-auto text-xs font-semibold uppercase tracking-[0.14em] text-[#93A7B8]"
          aria-label="Core capabilities"
        >
          {CAPABILITIES.map((capability, index) => (
            <li key={capability} className="flex shrink-0 items-center gap-4">
              {index > 0 ? (
                <span aria-hidden className="text-white/25">
                  ·
                </span>
              ) : null}
              {capability}
            </li>
          ))}
        </ul>
      </motion.div>
    </section>
  );
}
