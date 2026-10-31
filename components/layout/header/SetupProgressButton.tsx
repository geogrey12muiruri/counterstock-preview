"use client";

import Link from "next/link";
import {
  ArrowRightIcon,
  CheckIcon,
} from "@/components/layout/header/HeaderIcons";
import { HeaderPopover } from "@/components/layout/header/HeaderPopover";
import type { StoreSetupChecklist } from "@/server/onboarding/setup-checklist";
import { cn } from "@/lib/utils";

function ProgressRing({ value }: { value: number }) {
  const radius = 7;
  const circumference = 2 * Math.PI * radius;
  return (
    <svg viewBox="0 0 18 18" className="size-[18px] -rotate-90" aria-hidden>
      <circle
        cx="9"
        cy="9"
        r={radius}
        fill="none"
        strokeWidth="2.25"
        className="stroke-white/10"
      />
      <circle
        cx="9"
        cy="9"
        r={radius}
        fill="none"
        strokeWidth="2.25"
        strokeLinecap="round"
        className="stroke-[#D98E3C] transition-[stroke-dashoffset]"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - value)}
      />
    </svg>
  );
}

export function SetupProgressButton({
  checklist,
}: {
  checklist: StoreSetupChecklist;
}) {
  if (checklist.allDone) return null;

  const progress = checklist.completedCount / Math.max(checklist.total, 1);
  const next = checklist.recommendedNext;

  return (
    <HeaderPopover
      label={`Setup: ${checklist.completedCount} of ${checklist.total} steps done`}
      triggerClassName="inline-flex size-9 shrink-0 items-center justify-center gap-2 rounded-full text-xs font-medium text-foreground transition hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8CC4EA]/60 aria-expanded:bg-white/[0.08] md:w-auto md:border md:border-white/[0.08] md:px-3"
      trigger={() => (
        <>
          <ProgressRing value={progress} />
          <span className="hidden md:inline">Setup</span>
          <span className="hidden tabular-nums text-muted-foreground md:inline">
            {checklist.completedCount}/{checklist.total}
          </span>
        </>
      )}
    >
      {(close) => (
        <div>
          <div className="px-4 pb-3 pt-4">
            <p className="text-sm font-semibold">Finish setting up</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {checklist.completedCount} of {checklist.total} done. A few steps
              and you can track and sell stock here.
            </p>
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-[#D98E3C]"
                style={{ width: `${Math.round(progress * 100)}%` }}
              />
            </div>
          </div>
          <ol className="border-t border-white/[0.06] p-1.5">
            {checklist.steps.map((step) => {
              const isNext = next?.id === step.id;
              return (
                <li key={step.id}>
                  <Link
                    href={step.href}
                    onClick={close}
                    className={cn(
                      "group flex items-center gap-3 rounded-lg px-2.5 py-2 transition hover:bg-white/[0.05]",
                      isNext && "bg-[#D98E3C]/[0.08]",
                    )}
                  >
                    <span
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-full",
                        step.done
                          ? "bg-[#5C9E93]/20 text-[#7FC1B5]"
                          : isNext
                            ? "ring-[1.5px] ring-[#D98E3C]"
                            : "ring-1 ring-white/20",
                      )}
                    >
                      {step.done ? <CheckIcon className="size-3" /> : null}
                    </span>
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate text-sm",
                        step.done
                          ? "text-muted-foreground line-through decoration-white/20"
                          : "text-foreground",
                      )}
                    >
                      {step.title}
                    </span>
                    {isNext ? (
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[#E9A65A]">
                        {step.cta}
                        <ArrowRightIcon className="size-3" />
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </HeaderPopover>
  );
}
