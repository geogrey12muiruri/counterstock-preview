import { MarketingFooter } from "@/components/marketing/MarketingFooter";
import { MarketingHeader } from "@/components/marketing/MarketingHeader";
import { MarketingHero } from "@/components/marketing/MarketingHero";
import { CatalogueSection } from "@/components/marketing/CatalogueSection";
import { LocationsSection } from "@/components/marketing/LocationsSection";
import { MarketingPricing } from "@/components/marketing/MarketingPricing";
import { ProductPrinciples } from "@/components/marketing/ProductPrinciples";

export function MarketingLanding() {
  return (
    <div className="min-h-dvh bg-[#1A1F24]/95 font-sans text-[#F2F4F5] antialiased">
      <MarketingHeader />
      <main>
        <MarketingHero />
        <ProductPrinciples />
        <CatalogueSection />
        <LocationsSection />
        <MarketingPricing />

      </main>
      <MarketingFooter />
    </div>
  );
}
