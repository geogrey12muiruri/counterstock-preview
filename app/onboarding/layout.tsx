import type { ReactNode } from "react";
import { AuthPageShell } from "@/components/auth/AuthPageShell";
import { AuthSheetBrand } from "@/components/auth/AuthSheetBrand";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { ModernAuthSheetCard } from "@/components/ui/modern-login-signup";

/**
 * Onboarding shell — presentation only.
 *
 * Must not resolve onboarding state or redirect: `/onboarding/ready` renders
 * after the organization becomes `complete`, so gating lives in `(flow)/layout`,
 * the entry page, and the Ready page itself.
 */
export default function OnboardingLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <AuthPageShell mobileFooter={false}>
      <ModernAuthSheetCard header={<AuthSheetBrand />}>
        {children}
        <div className="mt-6 flex justify-center md:hidden">
          <LogoutButton tone="onDark" />
        </div>
      </ModernAuthSheetCard>
      <div className="hidden justify-center pb-6 md:flex">
        <LogoutButton tone="onDark" />
      </div>
    </AuthPageShell>
  );
}
