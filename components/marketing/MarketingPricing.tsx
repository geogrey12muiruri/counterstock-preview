"use client";

import Link from "next/link";
import { useMemo } from "react";
import { motion } from "framer-motion";
import getScrollAnimation from "@/components/marketing/getScrollAnimation";
import ScrollAnimationWrapper from "@/components/marketing/ScrollAnimationWrapper";
import { BTN_LG, DISPLAY_2, DISPLAY_3, EYEBROW, FOCUS_RING, LEDE_ON_DARK, SHELL } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

type Plan = {
  name: string;
  price: string;
  priceNote?: string;
  features: readonly string[];
  href: string;
  featured?: boolean;
};

const PLANS: readonly Plan[] = [
  {
    name: "Free",
    price: "Free",
    features: [
      "1 store workspace",
      "Product catalogue & SKUs",
      "Opening stock & balances",
      "2 team seats",
      "Browser access on any device",
    ],
    href: "/register",
  },
  {
    name: "Standard",
    price: "$19",
    priceNote: "/ mo",
    features: [
      "Multi-location inventory",
      "Transfers between warehouses",
      "Stock movements ledger",
      "Purchasing & receiving",
      "Sales orders & store sell prices",
    ],
    href: "/login?next=%2Fworkspace%2Fbilling%3Fplan%3Dstandard",
    featured: true,
  },
  {
    name: "Business",
    price: "$49",
    priceNote: "/ mo",
    features: [
      "Everything in Standard",
      "Role-based team access",
      "Store switching",
      "Operational dashboards",
      "Priority onboarding support",
      "New features first",
    ],
    href: "/login?next=%2Fworkspace%2Fbilling%3Fplan%3Dbusiness",
  },
] as const;

function PlanCheck() {
  return (
    <svg
      className="mt-0.5 size-4 shrink-0 text-[#5C9E93]"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden
    >
      <circle cx="8" cy="8" r="7.25" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M4.75 8.25L6.9 10.4 11.25 5.75"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function MarketingPricing() {
  const scrollAnimation = useMemo(() => getScrollAnimation(), []);

  return (
    <section
      id="pricing"
      className="bg-[#1A1F24]/95 text-[#F2F4F5]"
      aria-labelledby="pricing-heading"
    >
      <div className={cn(SHELL, "py-12 lg:py-16")}>
        <ScrollAnimationWrapper className="mx-auto max-w-2xl text-center">
          <motion.p
            variants={scrollAnimation}
            className={cn(EYEBROW, "tracking-[0.18em] text-[#D98E3C]")}
          >
            Pricing
          </motion.p>
          <motion.h2
            id="pricing-heading"
            variants={scrollAnimation}
            className={cn(DISPLAY_2, "mt-2.5 text-white")}
          >
            Choose your plan
          </motion.h2>
          <motion.p
            variants={scrollAnimation}
            className={cn(LEDE_ON_DARK, "mx-auto mt-3 max-w-md")}
          >
            Start free on one store, then move to Standard for multi-location ops
            or Business for team access and priority onboarding.
          </motion.p>
        </ScrollAnimationWrapper>

        <div className="mt-8 grid grid-cols-1 gap-4 sm:mt-10 sm:grid-cols-3 sm:gap-5 lg:gap-6">
          {PLANS.map((plan) => (
            <ScrollAnimationWrapper key={plan.name} className="flex">
              <motion.div
                variants={scrollAnimation}
                className={cn(
                  "flex w-full flex-col border px-5 py-6 sm:px-6 sm:py-7",
                  plan.featured
                    ? "border-[#D98E3C]/50 bg-white/[0.03]"
                    : "border-white/15",
                )}
              >
                <p className="text-sm font-semibold tracking-[-0.02em] text-white">
                  {plan.name}
                </p>

                <ul className="mt-5 flex flex-grow flex-col gap-2.5 text-left text-sm text-[#D5E1E6]">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2.5">
                      <PlanCheck />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-8 flex flex-col items-stretch gap-4">
                  <p className="text-center text-2xl font-bold tracking-[-0.03em] text-white">
                    {plan.price}
                    {plan.priceNote ? (
                      <span className="text-base font-medium text-[#93A7B8]">
                        {plan.priceNote}
                      </span>
                    ) : null}
                  </p>
                  <Link
                    href={plan.href}
                    className={cn(
                      BTN_LG,
                      "rounded-md text-center",
                      plan.featured
                        ? "border-transparent bg-[#55c99b] font-semibold text-[#073b52] hover:bg-[#78d8b0]"
                        : "border border-white/20 bg-transparent font-semibold text-[#F2F4F5] hover:border-white/40 hover:bg-white/5",
                      FOCUS_RING,
                    )}
                  >
                    Select
                  </Link>
                </div>
              </motion.div>
            </ScrollAnimationWrapper>
          ))}
        </div>

        <ScrollAnimationWrapper className="mt-10 border-t border-white/10 pt-8 sm:mt-12">
          <motion.div
            variants={scrollAnimation}
            className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center"
          >
            <div className="max-w-lg text-left">
              <h3 className={cn(DISPLAY_3, "font-bold text-white")}>
                Ready to run stock with clarity?
              </h3>
              <p className="mt-1.5 text-sm leading-5 text-[#B7C5CF]">
                Create a workspace and set up your catalogue, locations, and
                first balances in minutes.
              </p>
            </div>
            <Link
              href="/register"
              className={cn(
                BTN_LG,
                "shrink-0 rounded-md border-transparent bg-[#55c99b] font-semibold text-[#073b52] hover:bg-[#78d8b0]",
                FOCUS_RING,
              )}
            >
              Get started
              <span aria-hidden className="ml-1">
                →
              </span>
            </Link>
          </motion.div>
        </ScrollAnimationWrapper>
      </div>
    </section>
  );
}
