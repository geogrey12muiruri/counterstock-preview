import Image from "next/image";
import { DISPLAY_2, EYEBROW, LEDE_ON_DARK, SHELL } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

const LOCATION_IMAGE =
  "https://res.cloudinary.com/dws2bgxg4/image/upload/v1789680471/HugeGlobal_nz3qvx.svg";

const LOCATION_CONCEPTS = [
  { label: "Stores", description: "Where sales happen" },
  { label: "Warehouses", description: "Where stock is held" },
  { label: "Transfers", description: "How stock moves between locations" },
] as const;

export function LocationsSection() {
  return (
    <section
      id="locations"
      className="bg-[#1A1F24]/95 text-[#F2F4F5]"
      aria-labelledby="locations-heading"
    >
      <div className={cn(SHELL, "py-10 lg:py-12")}>
        <div className="max-w-2xl">
          <p className={cn(EYEBROW, "tracking-[0.18em] text-[#D98E3C]")}>
            Locations
          </p>
          <h2
            id="locations-heading"
            className={cn(DISPLAY_2, "mt-2 text-white")}
          >
            Know where your inventory actually lives.
          </h2>
          <p className={cn(LEDE_ON_DARK, "mt-3 max-w-md")}>
            Organize stores and warehouses so inventory is understood at the
            location where it is physically held and managed.
          </p>
        </div>

        <Image
          src={LOCATION_IMAGE}
          alt="Global map connecting stores and warehouses across locations"
          width={1200}
          height={600}
          className="mt-7 h-auto w-full sm:mt-8"
          sizes="(max-width: 1180px) 100vw, 1180px"
          unoptimized
        />

        <ul className="mt-6 flex flex-col gap-3 border-t border-white/10 pt-5 sm:flex-row sm:gap-0">
          {LOCATION_CONCEPTS.map((concept, index) => (
            <li
              key={concept.label}
              className={cn(
                "flex-1 sm:px-5",
                index === 0 && "sm:pl-0",
                index === LOCATION_CONCEPTS.length - 1 && "sm:pr-0",
                index > 0 && "sm:border-l sm:border-white/10",
              )}
            >
              <p className="text-[0.625rem] font-bold uppercase tracking-[0.16em] text-[#93A7B8]">
                {concept.label}
              </p>
              <p className="mt-1 text-sm leading-5 text-[#B7C5CF]">
                {concept.description}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
