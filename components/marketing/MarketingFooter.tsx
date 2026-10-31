import Link from "next/link";
import { BrandMark } from "@/components/brand/BrandMark";
import { BRAND } from "@/lib/brand";
import { FOCUS_RING, SHELL } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

const PRODUCT_LINKS = [
  ["Features", "#product"],
  ["How it works", "#how-it-works"],
  ["Locations", "#locations"],
  ["Pricing", "#pricing"],
] as const;

const ENGAGE_LINKS = [
  ["About", "#how-it-works"],
  ["Sign in", "/login"],
  ["Create account", "/register"],
] as const;

const COMPANY_LINKS = [
  ["Inventory", "#inventory"],
  ["Operations", "#operations"],
] as const;

const brandMarkClassName = "mb-5";

const linkClassName = cn(
  "text-sm text-[#93A7B8] transition-colors hover:text-[#D98E3C]",
  FOCUS_RING,
);

const socialClassName = cn(
  "inline-flex size-9 items-center justify-center text-[#B7C5CF] transition-colors hover:text-[#D98E3C]",
  FOCUS_RING,
);

function FacebookIcon() {
  return (
    <svg className="size-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M14 9h3V6h-3c-1.7 0-3 1.3-3 3v2H8v3h3v7h3v-7h3l1-3h-4V9c0-.6.4-1 1-1z" />
    </svg>
  );
}

function TwitterIcon() {
  return (
    <svg className="size-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M18.9 6.3c-.6.3-1.2.5-1.9.6.7-.4 1.2-1.1 1.4-1.9-.6.4-1.4.7-2.1.8A3.3 3.3 0 0 0 12 8.7c0 .3 0 .5.1.8-2.7-.1-5.1-1.4-6.7-3.4-.3.5-.4 1.1-.4 1.7 0 1.1.6 2.1 1.4 2.7-.5 0-1-.2-1.4-.4v.1c0 1.6 1.1 2.9 2.6 3.2-.3.1-.6.1-.9.1-.2 0-.4 0-.6-.1.4 1.3 1.6 2.2 3 2.2A6.6 6.6 0 0 1 5 16.6 9.3 9.3 0 0 0 10 18c6 0 9.3-5 9.3-9.3v-.4c.6-.5 1.2-1.1 1.6-1.8-.6.3-1.2.4-1.9.5z" />
    </svg>
  );
}

function InstagramIcon() {
  return (
    <svg className="size-4" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect
        x="3"
        y="3"
        width="18"
        height="18"
        rx="5"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" />
    </svg>
  );
}

export function MarketingFooter() {
  const year = new Date().getFullYear();

  return (
    <footer id="who-its-for" className="border-t border-white/10 bg-[#1A1F24] text-[#F2F4F5]">
      <div
        className={cn(
          SHELL,
          "grid grid-cols-2 gap-8 py-12 sm:grid-cols-12 sm:gap-6 lg:py-14",
        )}
      >
        <div className="col-span-2 flex flex-col items-start sm:col-span-5 lg:col-span-4">
          <BrandMark
            href="/"
            tone="dark"
            size="sm"
            className={brandMarkClassName}
          />
          <p className="mb-5 max-w-sm text-sm leading-6 text-[#93A7B8]">
            <strong className="font-medium text-[#F2F4F5]">{BRAND.name}</strong>{" "}
            is the inventory and operations platform for knowing what you have,
            where it is, and what happens next.
          </p>
          <div className="mb-6 flex items-center gap-1">
            <a
              href="https://facebook.com"
              className={socialClassName}
              aria-label="Facebook"
              rel="noopener noreferrer"
              target="_blank"
            >
              <FacebookIcon />
            </a>
            <a
              href="https://twitter.com"
              className={socialClassName}
              aria-label="X"
              rel="noopener noreferrer"
              target="_blank"
            >
              <TwitterIcon />
            </a>
            <a
              href="https://instagram.com"
              className={socialClassName}
              aria-label="Instagram"
              rel="noopener noreferrer"
              target="_blank"
            >
              <InstagramIcon />
            </a>
          </div>
          <p className="text-xs text-[#6B7F8F]">
            ©{year} — {BRAND.name}
          </p>
        </div>

        <div className="flex flex-col sm:col-span-2 sm:col-start-7">
          <p className="mb-3 text-sm font-semibold text-white">Product</p>
          <ul className="space-y-2">
            {PRODUCT_LINKS.map(([label, href]) => (
              <li key={href}>
                <Link href={href} className={linkClassName}>
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col sm:col-span-2 sm:col-start-9">
          <p className="mb-3 text-sm font-semibold text-white">Engage</p>
          <ul className="space-y-2">
            {ENGAGE_LINKS.map(([label, href]) => (
              <li key={href}>
                <Link href={href} className={linkClassName}>
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="col-span-2 flex flex-col sm:col-span-2 sm:col-start-11">
          <p className="mb-3 text-sm font-semibold text-white">Explore</p>
          <ul className="space-y-2">
            {COMPANY_LINKS.map(([label, href]) => (
              <li key={href}>
                <Link href={href} className={linkClassName}>
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  );
}
