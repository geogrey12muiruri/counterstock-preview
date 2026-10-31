import Link from "next/link";
import { CounterstockMarkIcon } from "@/components/brand/CounterstockMarkIcon";
import { BRAND } from "@/lib/brand";
import {
  BRAND_TAGLINE_CLASS,
  BRAND_TAGLINE_CLASS_LIGHT,
  FOCUS_RING,
} from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

type BrandMarkProps = {
  href?: string;
  showTagline?: boolean;
  /** Show product name beside the mark (default true). */
  showName?: boolean;
  layout?: "inline" | "stacked";
  size?: "sm" | "md" | "lg";
  /** Which ground the mark sits on. Drives the tagline / wordmark colour. */
  tone?: "dark" | "light";
  className?: string;
};

const iconHeights = {
  sm: "h-7",
  md: "h-8",
  lg: "h-11",
} as const;

const wordmarkSize = {
  sm: "text-base",
  md: "text-lg",
  lg: "text-2xl",
} as const;

export function BrandMark({
  href,
  showTagline = false,
  showName = true,
  layout = "inline",
  size = "md",
  tone = "dark",
  className,
}: BrandMarkProps) {
  const stacked = layout === "stacked";
  const light = tone === "light";

  const content = (
    <>
      <span
        className={cn(
          "inline-flex items-center gap-2.5",
          stacked && "flex-col gap-3",
        )}
      >
        <CounterstockMarkIcon
          title={BRAND.name}
          className={cn("w-auto", iconHeights[size])}
        />
        {showName ? (
          <span
            className={cn(
              "font-semibold tracking-tight",
              wordmarkSize[size],
              light ? "text-[#F2F4F5]" : "text-foreground",
            )}
          >
            {BRAND.name}
          </span>
        ) : null}
      </span>
      {showTagline ? (
        <p
          className={cn(
            light ? BRAND_TAGLINE_CLASS_LIGHT : BRAND_TAGLINE_CLASS,
            stacked && "text-center",
          )}
        >
          {BRAND.tagline}
        </p>
      ) : null}
    </>
  );

  const shellClass = cn(
    "rounded-lg",
    stacked
      ? "flex flex-col items-center gap-3"
      : "flex items-center gap-2.5",
    className,
  );

  if (href) {
    return (
      <Link
        href={href}
        prefetch={false}
        className={cn(shellClass, FOCUS_RING)}
        aria-label={`${BRAND.name} — ${BRAND.tagline}`}
      >
        {content}
      </Link>
    );
  }

  return <div className={shellClass}>{content}</div>;
}
