"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { BrandMark } from "@/components/brand/BrandMark";
import { BRAND } from "@/lib/brand";
import { FOCUS_RING, SHELL } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

const LINKS = [
  ["Features", "#product"],
  ["Solutions", "#who-its-for"],
  ["About", "#how-it-works"],
  ["Pricing", "#pricing"],
] as const;

const brandMarkClassName = "shrink-0";

const navLinkClassName = cn(
  "inline-flex min-h-10 items-center rounded-md px-2 py-2",
  "text-sm font-medium text-[#F2F4F5]",
  "transition-colors duration-200",
  "hover:bg-white/[0.04] hover:text-white",
  FOCUS_RING,
);

const loginClassName = cn(
  "inline-flex min-h-10 items-center justify-center",
  "rounded-md px-4 py-2.5",
  "text-sm font-semibold text-[#19364A]",
  "bg-[#E89A2D]",
  "transition-colors duration-200",
  "hover:bg-[#F0AC45]",
  FOCUS_RING,
);

const primaryCtaClassName = cn(
  "inline-flex min-h-10 items-center justify-center",
  "whitespace-nowrap rounded-md px-4 py-2.5",
  "text-sm font-semibold text-white",
  "bg-[#073B52]",
  "transition-colors duration-200",
  "hover:bg-[#0A506D]",
  FOCUS_RING,
);

function MenuGlyph({ open }: { open: boolean }) {
  return (
    <svg
      className="size-5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {open ? (
        <>
          <path d="M6 6l12 12" />
          <path d="M18 6L6 18" />
        </>
      ) : (
        <>
          <path d="M4 7h16" />
          <path d="M4 12h16" />
          <path d="M4 17h16" />
        </>
      )}
    </svg>
  );
}

export function MarketingHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const panelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
        toggleRef.current?.focus();
      }
    }

    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");

    function onViewportChange(event: MediaQueryListEvent | MediaQueryList) {
      if (event.matches) {
        setMenuOpen(false);
      }
    }

    onViewportChange(media);

    media.addEventListener("change", onViewportChange);

    return () => {
      media.removeEventListener("change", onViewportChange);
    };
  }, []);

  function closeMenu() {
    setMenuOpen(false);
  }

  return (
    <header className="sticky top-0 z-50 border-b border-white/[0.08] bg-[#1A1F24]/95 text-[#F2F4F5] backdrop-blur-md">
      {/* ================================================================
          HEADER BAR
          ================================================================ */}
      <div
        className={cn(
          SHELL,
          "grid h-16 items-center",
          "grid-cols-[minmax(0,1fr)_auto]",
          "lg:h-[4.25rem]",
          "lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]",
          "lg:gap-8",
        )}
      >
        {/* Brand */}
        <BrandMark
          href="/"
          tone="dark"
          size="md"
          className={brandMarkClassName}
        />

        {/* ============================================================
            DESKTOP NAVIGATION
            ============================================================ */}
        <nav
          aria-label="Main navigation"
          className="hidden items-center justify-center gap-4 lg:flex xl:gap-5"
        >
          {LINKS.map(([label, href]) => (
            <Link key={href} href={href} className={navLinkClassName}>
              {label}
            </Link>
          ))}
        </nav>

        {/* ============================================================
            DESKTOP ACTIONS
            ============================================================ */}
        <div className="hidden items-center justify-end gap-2.5 lg:flex">
          <Link href="/login" className={loginClassName}>
            Login
          </Link>

          <Link href="/register" className={primaryCtaClassName}>
            Try {BRAND.name} free
            <span aria-hidden="true" className="ml-1">
              →
            </span>
          </Link>
        </div>

        {/* ============================================================
            MOBILE MENU BUTTON
            ============================================================ */}
        <div className="flex items-center justify-end lg:hidden">
          <button
            ref={toggleRef}
            type="button"
            className={cn(
              "inline-flex size-11 items-center justify-center",
              "rounded-md text-[#F2F4F5]",
              "transition-colors duration-200",
              "hover:bg-white/[0.06] hover:text-white",
              FOCUS_RING,
            )}
            aria-expanded={menuOpen}
            aria-controls={panelId}
            aria-label={
              menuOpen ? "Close navigation menu" : "Open navigation menu"
            }
            onClick={() => setMenuOpen((open) => !open)}
          >
            <MenuGlyph open={menuOpen} />
          </button>
        </div>
      </div>

      {/* ================================================================
          MOBILE NAVIGATION
          ================================================================ */}
      <div
        id={panelId}
        hidden={!menuOpen}
        className="absolute inset-x-0 top-full lg:hidden"
      >
        <div className={cn(SHELL, "py-3")}>
          <div
            className={cn(
              "overflow-hidden rounded-xl",
              "border border-white/[0.09]",
              "bg-[#1A1F24]",
              "shadow-[0_20px_45px_rgba(0,0,0,0.28)]",
            )}
          >
            <div className="p-3 sm:p-4">
              {/* Navigation links */}
              <nav
                aria-label="Mobile navigation"
                className="grid grid-cols-2 gap-1"
              >
                {LINKS.map(([label, href]) => (
                  <Link
                    key={href}
                    href={href}
                    className={cn(
                      "flex min-h-11 items-center rounded-lg",
                      "px-3 py-2.5",
                      "text-[0.9375rem] font-medium text-[#F2F4F5]",
                      "transition-colors duration-200",
                      "hover:bg-white/[0.05] hover:text-white",
                      FOCUS_RING,
                    )}
                    onClick={closeMenu}
                  >
                    {label}
                  </Link>
                ))}
              </nav>

              {/* Actions */}
              <div className="mt-4 grid grid-cols-[0.7fr_1.3fr] gap-2 border-t border-white/[0.08] pt-4">
                <Link
                  href="/login"
                  className={cn(loginClassName, "w-full")}
                  onClick={closeMenu}
                >
                  Login
                </Link>

                <Link
                  href="/register"
                  className={cn(primaryCtaClassName, "w-full")}
                  onClick={closeMenu}
                >
                  Try {BRAND.name} free
                  <span aria-hidden="true" className="ml-1">
                    →
                  </span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}