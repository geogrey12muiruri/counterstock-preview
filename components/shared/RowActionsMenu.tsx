"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  BTN_GHOST,
  DATA_TD_MUTED,
} from "@/lib/ui/app-shell-styles";
import { cn } from "@/lib/utils";

export type RowActionItem = {
  id: string;
  label: string;
  onSelect: () => void;
  /** Danger styling for discontinue / archive / remove */
  tone?: "default" | "danger";
  disabled?: boolean;
};

type RowActionsMenuProps = {
  label?: string;
  textTrigger?: boolean;
  disabled?: boolean;
  items: RowActionItem[];
  empty?: ReactNode;
};

type MenuStyle = {
  top?: number;
  bottom?: number;
  left: number;
};

/**
 * Compact ⋮ menu for table row actions.
 * Portals to `document.body` so table `overflow-*` wrappers cannot clip it.
 */
export function RowActionsMenu({
  label = "Row actions",
  textTrigger = false,
  disabled = false,
  items,
  empty,
}: RowActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<MenuStyle | null>(null);
  const [mounted, setMounted] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    setMounted(true);
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setStyle(null);
      return;
    }

    function place() {
      const button = buttonRef.current;
      const menu = menuRef.current;
      if (!button) return;

      const rect = button.getBoundingClientRect();
      const menuHeight = menu?.offsetHeight ?? items.length * 40 + 8;
      const menuWidth = menu?.offsetWidth ?? 168;
      const gap = 4;
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp = spaceBelow < menuHeight + gap && rect.top > spaceBelow;
      const left = Math.min(
        Math.max(8, rect.right - menuWidth),
        window.innerWidth - menuWidth - 8,
      );

      if (openUp) {
        setStyle({
          bottom: window.innerHeight - rect.top + gap,
          left,
        });
      } else {
        setStyle({
          top: rect.bottom + gap,
          left,
        });
      }
    }

    place();
    // Re-measure after paint once menu has real height/width
    const raf = requestAnimationFrame(place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, items.length]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (items.length === 0) {
    return (
      <span className={`${DATA_TD_MUTED} block text-right`}>
        {empty ?? "—"}
      </span>
    );
  }

  return (
    <div className="relative flex justify-end">
      <button
        ref={buttonRef}
        type="button"
        className={
          textTrigger
            ? "min-h-11 px-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:opacity-50 sm:min-h-9"
            : cn(BTN_GHOST, "size-9 min-h-11 p-0 sm:min-h-9")
        }
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        {textTrigger ? (
          "Actions"
        ) : (
          <span aria-hidden className="text-base leading-none tracking-widest">
            ⋮
          </span>
        )}
      </button>
      {mounted && open
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              style={{
                position: "fixed",
                top: style?.top,
                bottom: style?.bottom,
                left: style?.left ?? 0,
                visibility: style ? "visible" : "hidden",
              }}
              className="dark z-[80] min-w-[10.5rem] overflow-hidden rounded-sm border border-border bg-surface-raised py-1 text-foreground shadow-lg"
            >
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled || disabled}
                  className={cn(
                    "block min-h-11 w-full px-3 py-2 text-left text-sm transition disabled:opacity-50",
                    item.tone === "danger"
                      ? "text-danger hover:bg-danger/10"
                      : "text-foreground hover:bg-surface-hover",
                  )}
                  onClick={() => {
                    setOpen(false);
                    item.onSelect();
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
