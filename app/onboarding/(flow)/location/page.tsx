import Link from "next/link";
import { CreateStoreForm } from "@/components/stores/CreateStoreForm";
import { AUTH_HEADING } from "@/components/auth/auth-glass-styles";
import { FOCUS_RING } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";
import { requireOnboardingStep } from "@/server/onboarding/onboarding-routes";

/**
 * Onboarding step 2 — first location.
 *
 * Reuses CreateStoreForm + createStoreForOrganization. No second
 * implementation. The form posts to /api/stores which enforces its own
 * entitlement + tenancy checks.
 *
 * Resume: once a location exists the step guard sends the user to the
 * product step, so a second location is never requested here.
 *
 * The BrandMark is rendered once by OnboardingLayout (inside ModernAuthSheetCard);
 * this page does not render a second mark.
 */
export default async function OnboardingLocationPage() {
  await requireOnboardingStep("location");

  return (
    <div className="space-y-6">
      <div className="space-y-1.5 text-center">
        <h1 className={AUTH_HEADING}>Create your first location</h1>
        <p className="text-[0.8125rem] leading-5 text-[#93A7B8]">
          A location is where you track stock — your shop, warehouse, or main
          office. A main stock area is created automatically; add more later
          only if you hold stock in more than one place.
        </p>
      </div>
      <CreateStoreForm nextPath="/onboarding/product" />
      <p className="text-center text-xs text-[#6B7F8F]">
        Skip for now?{" "}
        <Link
          href="/workspace"
          className={cn(
            "text-white underline-offset-2 hover:underline",
            FOCUS_RING,
          )}
        >
          Go to workspace
        </Link>
      </p>
    </div>
  );
}