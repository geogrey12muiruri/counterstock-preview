import { ImageAutoSlider } from "@/components/ui/image-auto-slider";
import { DISPLAY_3, SHELL } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

const PRODUCT_SLIDES = [
  {
    src: "https://res.cloudinary.com/dws2bgxg4/image/upload/v1789651206/p5_jsrjfw.png",
    alt: "Freight truck on a highway at sunset",
    label: "Transfers",
    title: "Stock in motion",
    description: "Move inventory between warehouses with a clear operational trail.",
  },
  {
    src: "https://res.cloudinary.com/dws2bgxg4/image/upload/v1789651205/p2_gegx9h.png",
    alt: "Warehouse staff walking an aisle between stocked orange racks",
    label: "Inventory",
    title: "Know what you have",
    description: "Live balances that tie every SKU to the location where it sits.",
  },
  {
    src: "https://res.cloudinary.com/dws2bgxg4/image/upload/v1789651205/p4_n7ialx.png",
    alt: "Delivery van open beside warehouse shelving and palletised boxes",
    label: "Locations",
    title: "Where stock lives",
    description: "Stores and warehouses as first-class places in one system.",
  },
  {
    src: "https://res.cloudinary.com/dws2bgxg4/image/upload/v1789651202/p1_qfmjoa.png",
    alt: "Loading dock with a delivery van and staff moving boxed stock",
    label: "Orders",
    title: "Fulfil from live stock",
    description: "Reserve and ship against real availability, not guesswork.",
  },
  {
    src: "https://res.cloudinary.com/dws2bgxg4/image/upload/v1789651203/p9_fvxcrs.png",
    alt: "Shipping container terminal with stacked containers at a port",
    label: "Purchasing",
    title: "Inbound under control",
    description: "Bring supplier stock into the right location with a clear receive path.",
  },
  {
    src: "https://res.cloudinary.com/dws2bgxg4/image/upload/v1789651200/p3_we3ovk.png",
    alt: "Forklift loading palletised boxes into a delivery trailer",
    label: "Movements",
    title: "Every change explained",
    description: "Before, delta, and after — so the stock history stays auditable.",
  },
  {
    src: "https://res.cloudinary.com/dws2bgxg4/image/upload/v1789651199/p7_mbh5ye.png",
    alt: "Freight truck and delivery van on a Netherlands map logistics scene",
    label: "Operations",
    title: "One shared workspace",
    description: "Catalogue, stock, orders, and team work in a single operational view.",
  },
] as const;

export function ProductPrinciples() {
  return (
    <section
      id="product"
      className="relative overflow-hidden bg-[#00223a] text-[#F2F4F5]"
      aria-labelledby="product-ribbon-title"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#1A1F24] via-[#1A1F24]/92 to-[#1A1F24]"
      />

      <div className="relative z-10 py-12 sm:py-10 lg:py-12">
        <div className={SHELL}>
          <h2
            id="product-ribbon-title"
            className={cn(DISPLAY_3, "text-[#F2F4F5]")}
          >
            Everything in one view.
          </h2>
          <p className="mt-2 max-w-md text-sm leading-6 text-[#93A7B8] sm:hidden">
            Catalogue, stock, locations, and orders — one operational picture.
          </p>
        </div>

        <ImageAutoSlider
          images={PRODUCT_SLIDES}
          durationSeconds={32}
          className="mt-6 py-2 sm:mt-0 sm:py-6"
        />
      </div>

      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-20 bg-gradient-to-t from-[#1A1F24] to-transparent"
      />
    </section>
  );
}
