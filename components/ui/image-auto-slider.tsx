"use client";

import Image from "next/image";
import { SHELL } from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

export type AutoSliderImage = {
  src: string;
  alt: string;
  /** Small uppercase product-area label shown on hover. */
  label?: string;
  /** Short capability title shown on hover. */
  title?: string;
  /** One-line supporting copy shown on hover. */
  description?: string;
};

type ImageAutoSliderProps = {
  images: readonly AutoSliderImage[];
  className?: string;
  /** Full loop duration in seconds. Default 28. */
  durationSeconds?: number;
};

function SlideOverlay({
  image,
  alwaysVisible,
}: {
  image: AutoSliderImage;
  alwaysVisible?: boolean;
}) {
  const hasOverlay =
    Boolean(image.label) ||
    Boolean(image.title) ||
    Boolean(image.description);

  if (!hasOverlay) return null;

  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-0 flex flex-col justify-end",
        "bg-gradient-to-t from-[#1A1F24]/95 via-[#1A1F24]/55 to-transparent",
        "px-4 pb-4 pt-16 sm:px-5 sm:pb-5",
        alwaysVisible
          ? "opacity-100"
          : cn(
              "opacity-0 transition-opacity duration-300 ease-out",
              "group-hover:opacity-100 group-focus-visible:opacity-100",
              "motion-reduce:transition-none",
            ),
      )}
    >
      {image.label ? (
        <p className="text-[0.625rem] font-bold uppercase tracking-[0.16em] text-[#D98E3C]">
          {image.label}
        </p>
      ) : null}
      {image.title ? (
        <p className="mt-1.5 text-sm font-semibold tracking-[-0.02em] text-[#F2F4F5] sm:text-base">
          {image.title}
        </p>
      ) : null}
      {image.description ? (
        <p className="mt-1 max-w-[22rem] text-xs leading-5 text-[#D5E1E6]/90 sm:text-[0.8125rem]">
          {image.description}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Mobile: full-width vertical stack with always-visible copy.
 * sm+: infinite horizontal marquee (unchanged large-screen composition).
 */
export function ImageAutoSlider({
  images,
  className,
  durationSeconds = 28,
}: ImageAutoSliderProps) {
  if (images.length === 0) return null;

  const track = [...images, ...images];

  return (
    <div className={cn("relative w-full", className)}>
      {/* Mobile stack — readable overlays, no clipped columns */}
      <div className={cn(SHELL, "flex flex-col gap-4 py-2 sm:hidden")}>
        {images.map((image) => (
          <article
            key={image.src}
            className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-white/10"
          >
            <Image
              src={image.src}
              alt={image.alt}
              fill
              sizes="100vw"
              className="object-cover object-center"
            />
            <SlideOverlay image={image} alwaysVisible />
          </article>
        ))}
      </div>

      {/* Tablet / desktop marquee */}
      <div className="relative hidden w-full overflow-hidden py-8 sm:block sm:py-10">
        <div className="image-auto-slider-mask w-full">
          <div
            className="image-auto-slider-track flex w-max gap-5 sm:gap-6"
            style={{ animationDuration: `${durationSeconds}s` }}
          >
            {track.map((image, index) => {
              const hasOverlay =
                Boolean(image.label) ||
                Boolean(image.title) ||
                Boolean(image.description);

              return (
                <div
                  key={`${image.src}-${index}`}
                  tabIndex={hasOverlay ? 0 : undefined}
                  className="image-auto-slider-item group relative h-56 w-80 shrink-0 overflow-hidden rounded-xl outline-none lg:h-72 lg:w-[26rem]"
                >
                  <Image
                    src={image.src}
                    alt={image.alt}
                    fill
                    sizes="(max-width: 1024px) 320px, 416px"
                    className="object-cover object-center transition-[transform,filter] duration-300 ease-out group-hover:scale-[1.04] group-focus-visible:scale-[1.04]"
                    priority={index < Math.min(images.length, 3)}
                  />
                  <SlideOverlay image={image} />
                </div>
              );
            })}
          </div>
        </div>

        <style>{`
          @keyframes image-auto-slider-scroll {
            from { transform: translateX(0); }
            to { transform: translateX(-50%); }
          }

          .image-auto-slider-track {
            animation-name: image-auto-slider-scroll;
            animation-timing-function: linear;
            animation-iteration-count: infinite;
          }

          .image-auto-slider-mask {
            mask-image: linear-gradient(
              90deg,
              transparent 0%,
              black 8%,
              black 92%,
              transparent 100%
            );
            -webkit-mask-image: linear-gradient(
              90deg,
              transparent 0%,
              black 8%,
              black 92%,
              transparent 100%
            );
          }

          .image-auto-slider-track:hover,
          .image-auto-slider-track:focus-within {
            animation-play-state: paused;
          }

          @media (prefers-reduced-motion: reduce) {
            .image-auto-slider-track {
              animation: none;
            }

            .image-auto-slider-mask {
              overflow-x: auto;
              mask-image: none;
              -webkit-mask-image: none;
            }
          }
        `}</style>
      </div>
    </div>
  );
}

/** Alias matching the upstream 21st.dev export name. */
export const Component = ImageAutoSlider;
