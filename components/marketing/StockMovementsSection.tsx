import Image from "next/image";
import { BRAND } from "@/lib/brand";
import { DISPLAY_2, EYEBROW, SHELL } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

export function StockMovementsSection() {
  return (
    <section id="movements" className="bg-[#003153] text-[#F2F4F5]">
      <div className={`${SHELL} grid gap-10 py-16 sm:py-20 lg:grid-cols-[0.8fr_1.2fr] lg:items-center lg:gap-16 lg:py-28`}>
        <div>
          <p className={cn(EYEBROW, "tracking-[0.18em] text-[#D98E3C]")}>
            Stock movements
          </p>
          <h2 className={cn(DISPLAY_2, "mt-3 max-w-lg")}>
            Make every stock change explainable.
          </h2>
          <p className="mt-5 max-w-md text-sm leading-6 text-[#D5E1E6]">
            Every stock change records the quantity before the movement, the change itself, and the resulting balance — giving your team a traceable operational history.
          </p>
          <div className="mt-8 flex items-center gap-3 text-xs font-bold uppercase tracking-[0.14em] text-[#D98E3C]">
            <span>Before</span>
            <span aria-hidden>+</span>
            <span>Delta</span>
            <span aria-hidden>=</span>
            <span>After</span>
          </div>
        </div>
        <div className="relative overflow-hidden border border-white/20 bg-[#00223a]">
          <Image
            src="/images/operations.png"
            alt={`${BRAND.name} operations interface showing stock activity`}
            width={1157}
            height={810}
            className="aspect-[1.42] w-full object-cover object-top"
          />
        </div>
      </div>
    </section>
  );
}
