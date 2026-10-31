"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { StoreSetupChecklist } from "@/server/onboarding/setup-checklist";
import {
  BTN_GHOST,
  BTN_PRIMARY,
  FIELD_LABEL,
} from "@/lib/ui/app-shell-styles";

const storageKey = (storeId: string) =>
  `bkg.setupChecklist.dismissed.${storeId}`;

type SetupChecklistCardProps = {
  checklist: StoreSetupChecklist;
  /** Compact layout for landing pages (e.g. Warehouses). */
  compact?: boolean;
};

export function SetupChecklistCard({
  checklist,
  compact = false,
}: SetupChecklistCardProps) {
  const [dismissed, setDismissed] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(storageKey(checklist.storeId)) === "1");
    } catch {
      setDismissed(false);
    }
    setReady(true);
  }, [checklist.storeId]);

  function dismiss() {
    try {
      localStorage.setItem(storageKey(checklist.storeId), "1");
    } catch {
      /* ignore */
    }
    setDismissed(true);
  }

  function restore() {
    try {
      localStorage.removeItem(storageKey(checklist.storeId));
    } catch {
      /* ignore */
    }
    setDismissed(false);
  }

  if (!ready) return null;

  if (dismissed || checklist.allDone) {
    if (checklist.allDone && dismissed) return null;
    if (checklist.allDone) {
      return (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-md border border-success/30 bg-success/5 px-4 py-3 text-sm">
          <p className="text-foreground">
            You&apos;re set up — you can track stock and run this location.
          </p>
          <button type="button" className={BTN_GHOST} onClick={dismiss}>
            Dismiss
          </button>
        </div>
      );
    }
    return (
      <div className="mb-6">
        <button type="button" className={BTN_GHOST} onClick={restore}>
          Show setup guide
        </button>
      </div>
    );
  }

  const pct = Math.round(
    (checklist.completedCount / Math.max(checklist.total, 1)) * 100,
  );
  const next = checklist.recommendedNext;

  if (compact) {
    return (
      <section className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/30 px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">
            Finish setting up
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {checklist.completedCount} of {checklist.total} done
            {next ? ` · Next: ${next.title}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {next ? (
            <Link href={next.href} className={BTN_PRIMARY}>
              {next.cta}
            </Link>
          ) : null}
          <button type="button" className={BTN_GHOST} onClick={dismiss}>
            Hide
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-md border border-border bg-muted/30 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            Get this location ready
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {checklist.completedCount} of {checklist.total} steps done. Finish
            these so you can see what you have and start selling.
          </p>
        </div>
        <button type="button" className={BTN_GHOST} onClick={dismiss}>
          Hide for now
        </button>
      </div>

      {next ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-primary/25 bg-primary/5 px-3 py-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">
              Recommended next
            </p>
            <p className="mt-0.5 text-sm font-medium text-foreground">
              {next.title}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {next.description}
            </p>
          </div>
          <Link href={next.href} className={BTN_PRIMARY}>
            {next.cta}
          </Link>
        </div>
      ) : null}

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className={FIELD_LABEL}>Progress</span>
          <span className="text-xs text-muted-foreground">{pct}%</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-border">
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <ol className="space-y-2">
        {checklist.steps.map((step, index) => (
          <li
            key={step.id}
            className={[
              "flex flex-wrap items-start justify-between gap-3 rounded-md border px-3 py-2.5",
              step.done
                ? "border-success/25 bg-success/5"
                : "border-border bg-background",
            ].join(" ")}
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-foreground">
                <span className="mr-2 text-muted-foreground">
                  {index + 1}.
                </span>
                {step.title}
                {step.done ? (
                  <span className="ml-2 text-xs font-normal text-success">
                    Done
                  </span>
                ) : null}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {step.description}
              </p>
            </div>
            {!step.done ? (
              <Link href={step.href} className={BTN_PRIMARY}>
                {step.cta}
              </Link>
            ) : (
              <Link href={step.href} className={BTN_GHOST}>
                Open
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
