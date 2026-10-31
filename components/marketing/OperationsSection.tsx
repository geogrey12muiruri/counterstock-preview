import { BRAND } from "@/lib/brand";
import { DISPLAY_2, EYEBROW, LEDE, SHELL } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

export function OperationsSection() {
  return (
    <section id="operations" className="bg-[#F2F4F5]">
      <div className={`${SHELL} py-16 sm:py-20 lg:py-28`}>
        <div className="grid gap-8 lg:grid-cols-[0.85fr_1.15fr] lg:items-end lg:gap-20">
          <div>
            <p className={cn(EYEBROW, "tracking-[0.18em] text-[#2F6B60]")}>
              Operations
            </p>
            <h2 className={cn(DISPLAY_2, "mt-3 max-w-lg text-[#00223a]")}>
              Turn everyday stock work into clear workflows.
            </h2>
          </div>
          <p className={cn(LEDE, "max-w-xl")}>
            {BRAND.name} is designed around explicit actions, clear permissions, consistent operations, and shared context. The result is a foundation your team can build on as more workflows become part of the system.
          </p>
        </div>
        <div className="mt-12 grid border-y border-[#003153]/15 sm:grid-cols-3">
          {[
            ["Explicit actions", "Make the change visible instead of silently overwriting quantity."],
            ["Clear permissions", "Give each team member the right operational context."],
            ["Traceable work", "Keep a shared history around what changed and why."],
          ].map(([title, body], index) => (
            <div key={title} className={`py-6 sm:px-7 ${index > 0 ? "border-t border-[#003153]/15 sm:border-l sm:border-t-0" : ""}`}>
              <h3 className="text-sm font-bold text-[#003153]">{title}</h3>
              <p className="mt-2 max-w-xs text-xs leading-5 text-[#4C6479]">{body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
