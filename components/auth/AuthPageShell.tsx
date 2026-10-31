"use client";

import type { ReactNode } from "react";
import { PoweredByBkg } from "@/components/auth/PoweredByBkg";
import {
  AuthDotsBackground,
  AuthVignette,
} from "@/components/ui/modern-login-signup";
import { AUTH_PAGE_BACKGROUND } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

type AuthPageShellProps = {
  children: ReactNode;
  className?: string;
  /** Set false when the page renders its own footer on mobile (e.g. inside a bottom sheet). */
  mobileFooter?: boolean;
};

/**
 * Auth shell — full-bleed app canvas on mobile, centered card stage on md+.
 * WebGL scene + vignette; keeps `.dark` so shared token utilities resolve.
 */
export function AuthPageShell({
  children,
  className,
  mobileFooter = true,
}: AuthPageShellProps) {
  return (
    <div
      className={cn(
        "auth-page-root dark relative flex min-h-dvh flex-col items-stretch justify-start overflow-x-hidden overflow-y-auto px-0 py-0",
        "md:items-center md:justify-center md:px-6 md:py-8",
        AUTH_PAGE_BACKGROUND,
        className,
      )}
    >
      <AuthDotsBackground />
      <AuthVignette />
      <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col md:flex-none md:items-center md:pb-6">
        {children}
      </div>
      <PoweredByBkg
        className={cn(
          "fixed inset-x-0 bottom-0 z-[2] pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2",
          !mobileFooter && "hidden md:block",
        )}
      />
    </div>
  );
}
