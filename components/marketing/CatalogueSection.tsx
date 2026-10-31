"use client";

import Image from "next/image";
import { useMemo } from "react";
import { motion } from "framer-motion";
import getScrollAnimation from "@/components/marketing/getScrollAnimation";
import ScrollAnimationWrapper from "@/components/marketing/ScrollAnimationWrapper";
import { DISPLAY_2, LEDE_ON_DARK, SHELL } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

const features = [
  "Consistent product & SKU catalogue.",
  "Live inventory across locations.",
  "Clear stock movements.",
  "Purchasing and order visibility.",
] as const;

function CircleCheckIcon() {
  return (
    <svg
      className="absolute top-0.5 -left-8 size-5 text-[#2FAB73]"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden
    >
      <circle cx="10" cy="10" r="9.25" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M6 10.2L8.6 12.8 14 7.4"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CatalogueSection() {
  const scrollAnimation = useMemo(() => getScrollAnimation(), []);

  return (
    <section
      id="how-it-works"
      className="bg-[#1A1F24]/95 text-[#F2F4F5]"
      aria-labelledby="how-it-works-heading"
    >
      {/*
        Use SHELL + padding only. Do not use outer mb/mt on the content shell —
        those margins collapsed against adjacent sections and showed as a
        background strip on the marketing page.
      */}
      <div className={cn(SHELL, "py-12 lg:py-16")}>
        <div className="grid grid-flow-row grid-cols-1 items-center gap-8 sm:grid-flow-col sm:grid-cols-2 sm:gap-10">
          <ScrollAnimationWrapper className="flex w-full justify-end">
            <motion.div className="h-full w-full p-2 sm:p-4" variants={scrollAnimation}>
              <Image
                src="https://res.cloudinary.com/dws2bgxg4/image/upload/v1789677181/Illustration2_jk57bf.png"
                alt="Person working on a laptop"
                width={508}
                height={414}
                className="h-auto w-full"
                quality={100}
              />
            </motion.div>
          </ScrollAnimationWrapper>

          <ScrollAnimationWrapper>
            <motion.div
              className="ml-auto flex w-full flex-col items-start justify-center lg:w-9/12"
              variants={scrollAnimation}
            >
              <h2
                id="how-it-works-heading"
                className={cn(DISPLAY_2, "text-[#F2F4F5]")}
              >
                We Provide Many Features You Can Use
              </h2>
              <p className={cn(LEDE_ON_DARK, "my-2 max-w-none")}>
                You can explore the features that we provide with fun and have
                their own functions each feature.
              </p>
              <ul className="ml-8 list-inside self-start text-[#D5E1E6]">
                {features.map((feature, index) => (
                  <motion.li
                    key={feature}
                    className="relative my-2"
                    custom={{ duration: 2 + index }}
                    variants={scrollAnimation}
                    whileHover={{
                      scale: 1.05,
                      transition: { duration: 0.2 },
                    }}
                  >
                    <CircleCheckIcon />
                    {feature}
                  </motion.li>
                ))}
              </ul>
            </motion.div>
          </ScrollAnimationWrapper>
        </div>
      </div>
    </section>
  );
}
