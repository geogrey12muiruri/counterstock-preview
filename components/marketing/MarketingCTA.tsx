import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { DISPLAY_2, FOCUS_RING, LEDE, SHELL } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

export function MarketingCTA() {
  return (
    <section id="pricing" className="bg-white">
      <div className={`${SHELL} flex flex-col gap-6 border-t border-[#003153]/15 py-14 sm:py-16 lg:flex-row lg:items-center lg:justify-between lg:py-20`}>
        <div>
          <h2 className={cn(DISPLAY_2, "text-[#00223a]")}>
            A clearer way to run your stock.
          </h2>
          <p className={cn(LEDE, "mt-2 max-w-xl")}>
            Build your inventory operation around a catalogue, locations, balances, and traceable movements.
          </p>
        </div>
        <Link
          href="/register"
          className={cn(
            "inline-flex w-fit items-center border-b border-[#003153]/40 pb-1 text-sm font-bold text-[#003153] hover:border-[#D98E3C] hover:text-[#8A4F10]",
            FOCUS_RING,
          )}
        >
          Explore {BRAND.name}
          <span aria-hidden="true" className="ml-2">→</span>
        </Link>
      </div>
    </section>
  );
}
