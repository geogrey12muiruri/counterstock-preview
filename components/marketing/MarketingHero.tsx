"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BRAND } from "@/lib/brand";
import {
  BTN_AMBER,
  BTN_LG,
  BTN_OUTLINE_ON_DARK,
  EYEBROW,
  FOCUS_RING,
  LEDE_ON_DARK,
  SHELL,
} from "@/lib/ui/surface-styles";
import { cn } from "@/lib/utils";

const CLOUDINARY_BASE = "https://res.cloudinary.com/dws2bgxg4/video/upload";
const VIDEO_VERSION = "v1789670301";
const VIDEO_PUBLIC_ID = "bkg-stock-video_phshdz";

const posterUrl = `${CLOUDINARY_BASE}/so_0,f_auto,q_auto,w_1920/${VIDEO_VERSION}/${VIDEO_PUBLIC_ID}.jpg`;
const desktopSrc = `${CLOUDINARY_BASE}/f_auto,q_auto,w_1920/${VIDEO_VERSION}/${VIDEO_PUBLIC_ID}.mp4`;
const mobileSrc = `${CLOUDINARY_BASE}/f_auto,q_auto,w_828/${VIDEO_VERSION}/${VIDEO_PUBLIC_ID}.mp4`;

/** Must stay solid and match the section ground — the caption notch is painted in this colour. */
const HERO_GROUND = "#1A1F24";

const HERO_DISPLAY =
  "text-[clamp(2.375rem,1.9rem+2.2vw,3.625rem)] font-bold leading-[1.06] tracking-[-0.028em] text-balance";

/**
 * Concave corner that makes the caption panel read as cut out of the media card.
 * The quarter circle is centred on the square's top-right corner.
 */
function NotchCorner({ className }: { className: string }) {
  return (
    <span
      aria-hidden
      className={cn("pointer-events-none absolute size-6", className)}
      style={{
        background: `radial-gradient(circle at 100% 0, transparent calc(1.5rem - 0.5px), ${HERO_GROUND} 1.5rem)`,
      }}
    />
  );
}

/**
 * Product video inside a rounded card, with a notched caption panel at the bottom-left.
 * Poster renders immediately; video fades in when ready.
 * Respects prefers-reduced-motion (poster only).
 */
function HeroVideoShowcase() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");

    function syncMotionPreference(event: MediaQueryListEvent | MediaQueryList) {
      setReduceMotion(event.matches);
    }

    syncMotionPreference(media);
    media.addEventListener("change", syncMotionPreference);
    return () => media.removeEventListener("change", syncMotionPreference);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || reduceMotion) return;

    function markReady() {
      setVideoReady(true);
      video?.play().catch(() => {
        /* autoplay blocked — poster remains visible */
      });
    }

    if (video.readyState >= 3) {
      markReady();
      return;
    }

    video.addEventListener("canplay", markReady);
    return () => video.removeEventListener("canplay", markReady);
  }, [reduceMotion]);

  return (
    <figure className="relative w-full">
      <div
        className={cn(
          "relative aspect-[4/5] overflow-hidden rounded-[1.75rem] bg-[#0d1418] min-[480px]:aspect-[4/3] md:aspect-[16/9] lg:aspect-[16/7]",
        )}
      >
        {/* Static poster — designed loading / fallback state; same box as video */}
        {/* eslint-disable-next-line @next/next/no-img-element -- Cloudinary video transform poster; not under image/upload remotePatterns */}
        <img
          src={posterUrl}
          alt=""
          width={1920}
          height={1080}
          decoding="async"
          fetchPriority="high"
          className="absolute inset-0 h-full w-full object-cover object-center"
          aria-hidden="true"
        />

        {!reduceMotion ? (
          <video
            ref={videoRef}
            className={cn(
              "absolute inset-0 h-full w-full object-cover object-center",
              "transition-opacity duration-700 ease-out",
              videoReady ? "opacity-100" : "opacity-0",
            )}
            muted
            loop
            playsInline
            autoPlay
            preload="auto"
            disablePictureInPicture
            aria-hidden="true"
            poster={posterUrl}
          >
            <source
              src={mobileSrc}
              type="video/mp4"
              media="(max-width: 767px)"
            />
            <source src={desktopSrc} type="video/mp4" />
          </video>
        ) : null}

        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent"
        />
      </div>

      <figcaption
        className="absolute bottom-0 left-0 w-[88%] max-w-[26rem] rounded-tr-[1.5rem] pr-5 pt-4 sm:w-auto sm:pr-8 sm:pt-5"
        style={{ backgroundColor: HERO_GROUND }}
      >
        <NotchCorner className="bottom-full left-0" />
        <NotchCorner className="bottom-0 left-full" />
        <p className="text-base font-bold tracking-[-0.02em] text-white sm:text-lg">
          Every shelf, one live count
        </p>
        <p className="mt-1 text-sm leading-[1.5] text-[#93A7B8]">
          Receive, move, and sell stock across shops and warehouses — the
          numbers stay in step.
        </p>
      </figcaption>
    </figure>
  );
}

export function MarketingHero() {
  return (
    <section
      className="relative overflow-hidden text-[#F2F4F5]"
      style={{ backgroundColor: HERO_GROUND }}
    >
      <div
        className={cn(
          SHELL,
          "relative grid gap-6 pb-10 pt-10 sm:pt-14 lg:grid-cols-[minmax(0,1.3fr)_auto_minmax(0,1fr)] lg:items-center lg:gap-12 lg:pb-14 lg:pt-20",
        )}
      >
        <h1 className={cn(HERO_DISPLAY, "text-white")}>
          <span className="block">Know your stock.</span>
          <span className="block">Run your business.</span>
        </h1>

        <div
          aria-hidden
          className="h-px w-16 bg-white/20 lg:h-full lg:min-h-32 lg:w-px"
        />

        <div>
          <p
            className={cn(
              EYEBROW,
              "mb-3 text-xs tracking-[0.14em] text-[#6ac8c5]",
            )}
          >
            Inventory · Purchasing · Operations
          </p>
          <p className={LEDE_ON_DARK}>
            One system for inventory, purchasing, warehouses, and orders — so
            your team always knows what you have, where it is, and what happens
            next.
          </p>

          <div className="mt-6 flex flex-col gap-3 min-[480px]:flex-row">
            <Link
              href="/register"
              className={cn(
                BTN_AMBER,
                BTN_LG,
                "group gap-2 rounded-md bg-[#e89a2d] py-4 text-base text-[#19364a] hover:bg-[#f0ac45] min-[480px]:py-3.5 min-[480px]:text-[0.9375rem]",
                FOCUS_RING,
              )}
            >
              Try {BRAND.name} free
              <svg
                aria-hidden
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="size-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
              >
                <path d="M4 10h12M11 5l5 5-5 5" />
              </svg>
            </Link>
            <Link
              href="#how-it-works"
              className={cn(
                BTN_OUTLINE_ON_DARK,
                BTN_LG,
                "rounded-md py-4 text-base hover:bg-white/5 min-[480px]:py-3.5 min-[480px]:text-[0.9375rem]",
                FOCUS_RING,
              )}
            >
              See how it works
            </Link>
          </div>

          <p className="mt-4 text-xs font-medium text-[#93A7B8]">
            Free plan for one store · Upgrade when you grow
          </p>
        </div>
      </div>

      <div className={cn(SHELL, "relative pb-12 sm:pb-16 lg:pb-20")}>
        <HeroVideoShowcase />
      </div>
    </section>
  );
}
