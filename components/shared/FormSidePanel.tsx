"use client";

import {
  useEffect,
  useId,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  BTN_GHOST,
  FORM_SIDE_PANEL,
  FORM_SIDE_PANEL_BACKDROP,
  FORM_SIDE_PANEL_BODY,
  FORM_SIDE_PANEL_FOOTER,
  FORM_SIDE_PANEL_HEADER,
  PAGE_DESCRIPTION,
  PAGE_TITLE,
} from "@/lib/ui/app-shell-styles";

type FormSidePanelProps = {
  open: boolean;
  title: string;
  description?: string | undefined;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode | undefined;
  /** When true, Escape / backdrop do nothing (e.g. save in flight). */
  closeDisabled?: boolean | undefined;
};

/**
 * Right-edge slide-over for create/edit forms — keeps the list in context
 * and the editor in the viewport (no scroll-to-bottom forms).
 */
export function FormSidePanel({
  open,
  title,
  description,
  onClose,
  children,
  footer,
  closeDisabled = false,
}: FormSidePanelProps) {
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!open) return;

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !closeDisabled) onClose();
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, closeDisabled]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="contents">
      <button
        type="button"
        className={FORM_SIDE_PANEL_BACKDROP}
        aria-label="Close panel"
        disabled={closeDisabled}
        onClick={() => {
          if (!closeDisabled) onClose();
        }}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        className={FORM_SIDE_PANEL}
      >
        <header className={FORM_SIDE_PANEL_HEADER}>
          <div className="min-w-0">
            <h2 id={titleId} className={`${PAGE_TITLE} text-lg sm:text-xl`}>
              {title}
            </h2>
            {description ? (
              <p id={descId} className={PAGE_DESCRIPTION}>
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            className={BTN_GHOST}
            disabled={closeDisabled}
            onClick={onClose}
          >
            Close
          </button>
        </header>
        <div className={FORM_SIDE_PANEL_BODY}>{children}</div>
        {footer ? (
          <footer className={FORM_SIDE_PANEL_FOOTER}>{footer}</footer>
        ) : null}
      </aside>
    </div>,
    document.body,
  );
}
