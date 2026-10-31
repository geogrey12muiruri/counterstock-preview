import Link from "next/link";
import {
  AUTH_HEADING,
  AUTH_SUBMIT_BUTTON,
} from "@/components/auth/auth-glass-styles";
import { requireOnboardingReady } from "@/server/onboarding/onboarding-routes";

/**
 * Onboarding step 4 — Ready. Outside `(flow)` on purpose: it renders once the
 * organization is `complete`, which is exactly when the flow gate redirects.
 *
 * First meaningful value milestone reached: verified business/account +
 * at least one location + at least one active product enabled for that
 * location. SetupChecklist remains available for incomplete/ongoing setup.
 *
 * The BrandMark is rendered once by OnboardingLayout (inside ModernAuthSheetCard);
 * this page does not render a second mark.
 */
export default async function OnboardingReadyPage() {
  await requireOnboardingReady();

  return (
    <div className="space-y-6">
      <div className="space-y-2 text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-success/15 text-success">
          <svg
            className="size-6"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>
        <h1 className={AUTH_HEADING}>You&apos;re ready</h1>
        <p className="text-[0.875rem] leading-6 text-[#93A7B8]">
          Your first location and product are set up. Head to your workspace to
          keep going — add stock, invite teammates, or start selling.
        </p>
      </div>
      <Link href="/workspace" className={AUTH_SUBMIT_BUTTON}>
        Go to workspace
      </Link>
    </div>
  );
}