"use client";

import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type HeaderPopoverProps = {
  label: string;
  trigger: (state: { open: boolean }) => ReactNode;
  triggerClassName?: string;
  /** Root wrapper; controls are fixed-size by default, pass `min-w-0` for triggers that may truncate. */
  className?: string;
  /** Panels anchor to the nearest positioned ancestor (`APP_HEADER_CLUSTER`), not the trigger, so they stay on-screen on phones. */
  align?: "start" | "end";
  panelClassName?: string;
  children: (close: () => void) => ReactNode;
};

export function HeaderPopover({
  label,
  trigger,
  triggerClassName,
  className = "shrink-0",
  align = "end",
  panelClassName,
  children,
}: HeaderPopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const pathname = usePathname();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={className}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className={triggerClassName}
      >
        {trigger({ open })}
      </button>
      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label={label}
          className={cn(
            "absolute top-full z-40 mt-3 w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-white/[0.08] bg-surface-raised text-foreground shadow-[0_24px_48px_-12px_rgba(0,0,0,0.6)]",
            align === "end" ? "right-0" : "left-0",
            panelClassName,
          )}
        >
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}

export const HEADER_ICON_BUTTON =
  "relative inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8CC4EA]/60 aria-expanded:bg-white/[0.08] aria-expanded:text-foreground";
