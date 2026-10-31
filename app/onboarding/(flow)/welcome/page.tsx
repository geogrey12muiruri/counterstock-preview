import Link from "next/link";
import {
  AUTH_HEADING,
  AUTH_SUBMIT_BUTTON,
} from "@/components/auth/auth-glass-styles";
import { BRAND } from "@/lib/brand";
import { FOCUS_RING } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";
import { requireOnboardingStep } from "@/server/onboarding/onboarding-routes";

/**
 * Onboarding step 1 — Welcome. Shown only while no location exists.
 * Next step is the first location (CreateStoreForm + createStoreForOrganization).
 *
 * The BrandMark is rendered once by OnboardingLayout (inside ModernAuthSheetCard),
 * matching the auth pages — the page itself does not render a second mark.
 */
export default async function OnboardingWelcomePage() {
  await requireOnboardingStep("welcome");

  return (
    <div className="space-y-6">
      <div className="space-y-2 text-center">
        <h1 className={AUTH_HEADING}>Welcome to {BRAND.name}</h1>
        <p className="text-[0.875rem] leading-6 text-[#93A7B8]">
          Let&apos;s get your first location set up in a few minutes. You can
          skip any step and come back later from your workspace.
        </p>
      </div>
      <ol className="space-y-3 text-left">
        <li className="flex gap-3">
          <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[#D98E3C]/15 text-xs font-semibold text-[#D98E3C]">
            1
          </span>
          <div>
            <p className="text-sm font-medium text-white">Add your first location</p>
            <p className="text-xs text-[#6B7F8F]">
              Your shop, warehouse, or main office. We&apos;ll add a stock
              area automatically.
            </p>
          </div>
        </li>
        <li className="flex gap-3">
          <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[#D98E3C]/15 text-xs font-semibold text-[#D98E3C]">
            2
          </span>
          <div>
            <p className="text-sm font-medium text-white">
              Add one product you sell
            </p>
            <p className="text-xs text-[#6B7F8F]">
              Just a name to start — SKU codes and pricing come next.
            </p>
          </div>
        </li>
        <li className="flex gap-3">
          <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[#D98E3C]/15 text-xs font-semibold text-[#D98E3C]">
            3
          </span>
          <div>
            <p className="text-sm font-medium text-white">
              Tell us how many you have (optional)
            </p>
            <p className="text-xs text-[#6B7F8F]">
              Record opening stock so you can see what&apos;s on hand.
            </p>
          </div>
        </li>
      </ol>
      <Link
        href="/onboarding/location"
        className={AUTH_SUBMIT_BUTTON}
      >
        Start with your first location
      </Link>
      <p className="text-center text-xs text-[#6B7F8F]">
        Already set up?{" "}
        <Link
          href="/workspace"
          className={cn(
            "font-medium text-white underline-offset-2 hover:underline",
            FOCUS_RING,
          )}
        >
          Go to workspace
        </Link>
      </p>
    </div>
  );
}