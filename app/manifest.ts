import type { MetadataRoute } from "next";
import { BRAND } from "@/lib/brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: BRAND.name,
    short_name: BRAND.name,
    description: BRAND.description,
    start_url: "/login",
    display: "standalone",
    background_color: BRAND.colors.paper,
    theme_color: BRAND.colors.prussian,
    icons: [
      {
        src: BRAND.markSrc,
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
