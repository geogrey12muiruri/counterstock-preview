import { AUTH_HEADING } from "@/components/auth/auth-glass-styles";
import { StockTheBooksForm } from "@/components/onboarding/StockTheBooksForm";
import { requireOnboardingStock } from "@/server/onboarding/onboarding-routes";

/**
 * Onboarding — Stock the books (Milestone B interstitial).
 *
 * Outside `(flow)` on purpose: the product milestone already makes the org
 * `complete`, which the flow gate would bounce to the workspace.
 */
export default async function OnboardingStockPage() {
  const { stock } = await requireOnboardingStock();

  return (
    <div className="space-y-6">
      <div className="space-y-1.5 text-center">
        <h1 className={AUTH_HEADING}>Stock the books</h1>
        <p className="text-[0.8125rem] leading-5 text-[#93A7B8]">
          Record what you have on hand so inventory stays honest. You can import
          a full list later, or skip and finish from the setup guide.
        </p>
      </div>
      <StockTheBooksForm
        warehouseId={stock.warehouseId}
        warehouseName={stock.warehouseName}
        skuId={stock.skuId}
        skuCode={stock.skuCode}
        productName={stock.productName}
      />
    </div>
  );
}
