import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { BRAND } from "@/lib/brand";
import "./globals.css";

const sans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-bkg-sans",
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: {
    default: `${BRAND.name} — ${BRAND.tagline}`,
    template: `%s | ${BRAND.name}`,
  },
  description: BRAND.description,
  applicationName: BRAND.applicationName,
  icons: {
    icon: [
      {
        url: BRAND.markSrc,
        type: "image/svg+xml",
        sizes: "any",
      },
    ],
    shortcut: [{ url: BRAND.markSrc, type: "image/svg+xml" }],
    apple: [{ url: BRAND.markSrc, type: "image/svg+xml" }],
  },
};

export const viewport: Viewport = {
  themeColor: BRAND.colors.prussian,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${sans.variable} antialiased`}>{children}</body>
    </html>
  );
}
