import type { ReactNode } from "react";
import { AuthContentTransition } from "@/components/auth/AuthContentTransition";
import { AuthPageShell } from "@/components/auth/AuthPageShell";
import { AuthSheetBrand } from "@/components/auth/AuthSheetBrand";
import { ModernAuthSheetCard } from "@/components/ui/modern-login-signup";

/**
 * Shared frame for every auth page. Living in a layout keeps the WebGL scene,
 * card, and brand mounted across auth navigations — only the page content swaps.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <AuthPageShell mobileFooter={false}>
      <ModernAuthSheetCard header={<AuthSheetBrand />}>
        <AuthContentTransition>{children}</AuthContentTransition>
      </ModernAuthSheetCard>
    </AuthPageShell>
  );
}
