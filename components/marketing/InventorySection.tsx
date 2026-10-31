import { DISPLAY_2, EYEBROW, LEDE, SHELL } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

export function InventorySection() {
  return (
    <section id="inventory" className="bg-white">
      <div className={`${SHELL} grid gap-10 py-16 sm:py-20 lg:grid-cols-[0.75fr_1.25fr] lg:items-center lg:gap-20 lg:py-28`}>
        <div>
          <p className={cn(EYEBROW, "tracking-[0.18em] text-[#2F6B60]")}>
            Inventory
          </p>
          <h2 className={cn(DISPLAY_2, "mt-3 max-w-md text-[#00223a]")}>
            See what you have, where you have it.
          </h2>
          <p className={cn(LEDE, "mt-5 max-w-md")}>
            Inventory balances connect a SKU to a warehouse, giving your team a clear view of available stock at the location where it exists.
          </p>
        </div>
        <div className="border-l-2 border-[#5C9E93] pl-6 sm:pl-10">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#4C6479]">
            The inventory model
          </p>
          <div className="mt-6 grid gap-0 sm:grid-cols-3">
            {[
              ["SKU", "What the item is"],
              ["Warehouse", "Where it is held"],
              ["Balance", "What quantity exists"],
            ].map(([label, description], index) => (
              <div key={label} className="relative border-t border-[#003153]/20 py-5 sm:border-l sm:border-t-0 sm:pl-5 sm:first:border-l-0 sm:first:pl-0">
                <span className="text-xl font-bold tracking-[-0.03em] text-[#003153]">{label}</span>
                <p className="mt-2 max-w-[12rem] text-xs leading-5 text-[#4C6479]">{description}</p>
                {index < 2 ? <span aria-hidden className="hidden text-[#D98E3C] sm:absolute sm:right-4 sm:top-6 sm:block">→</span> : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
