"use client";

import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  BTN_DANGER,
  BTN_GHOST,
  BTN_PRIMARY,
  FOCUS_RING,
  FORM_SIDE_PANEL_BACKDROP,
  PAGE_DESCRIPTION,
  PAGE_TITLE,
} from "@/lib/ui/app-shell-styles";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { cn } from "@/lib/utils";

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  /** Consequence summary — what will happen if confirmed. */
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Danger styling for irreversible / destructive confirms. */
  destructive?: boolean;
  pending?: boolean;
  failure?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Accessible confirmation foundation (Feature 5 · Phase 3).
 * Not wired into domain actions yet — Phase 5 will adopt it.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Back",
  destructive = false,
  pending = false,
  failure = null,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    cancelRef.current?.focus();

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !pending) {
        e.preventDefault();
        onCancel();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;

      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, pending, onCancel]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="contents">
      <button
        type="button"
        className={FORM_SIDE_PANEL_BACKDROP}
        aria-label="Dismiss dialog"
        disabled={pending}
        onClick={() => {
          if (!pending) onCancel();
        }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className={cn(
          "dark fixed left-1/2 top-1/2 z-[60] w-[min(100%-2rem,28rem)] -translate-x-1/2 -translate-y-1/2",
          "border border-border bg-background text-foreground shadow-xl",
          "rounded-sm p-4 sm:p-5",
        )}
      >
        <h2 id={titleId} className={`${PAGE_TITLE} text-lg sm:text-xl`}>
          {title}
        </h2>
        <div id={descId} className={`${PAGE_DESCRIPTION} mt-2`}>
          {description}
        </div>
        {failure ? (
          <FlashMessage tone="danger" className="mt-3">
            {failure}
          </FlashMessage>
        ) : null}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            className={BTN_GHOST}
            disabled={pending}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={cn(
              destructive ? BTN_DANGER : BTN_PRIMARY,
              destructive && "h-9 px-3 text-sm",
              FOCUS_RING,
            )}
            disabled={pending}
            onClick={onConfirm}
          >
            {pending ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
