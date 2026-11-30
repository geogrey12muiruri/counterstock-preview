import { FirstProductForm } from "@/components/onboarding/FirstProductForm";
import { AUTH_HEADING } from "@/components/auth/auth-glass-styles";
import { requireOnboardingStep } from "@/server/onboarding/onboarding-routes";

/**
 * Onboarding step 3 — first product.
 *
 * The store comes from resolveOnboardingState (never from the URL), so direct
 * access works and a foreign storeId cannot be injected. It is still only a
 * selector: /api/onboarding/products/[storeId] re-authorizes the store.
 *
 * The BrandMark is rendered once by OnboardingLayout (inside ModernAuthSheetCard);
 * this page does not render a second mark.
 */
export default async function OnboardingProductPage() {
  const { storeId } = await requireOnboardingStep("product");

  return (
    <div className="space-y-6">
      <div className="space-y-1.5 text-center">
        <h1 className={AUTH_HEADING}>Add your first product</h1>
        <p className="text-[0.8125rem] leading-5 text-[#93A7B8]">
          Just a name to start — next you&apos;ll record opening stock. Pricing
          comes when you&apos;re ready to sell.
        </p>
      </div>
      <FirstProductForm storeId={storeId} />
    </div>
  );
}
