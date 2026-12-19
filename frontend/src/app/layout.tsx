import type { Metadata, Viewport } from "next";
import { Kantumruy_Pro, Moul } from "next/font/google";
import { appConfig } from "@/config/app";
import { preferencesBootScript } from "@/lib/preferences";
import { AppProviders } from "@/providers/app-providers";
import "./globals.css";
// Metropolis Regular: the ID card typeface. Only the regular face is loaded, on purpose: the cards the
// university already prints use it with browser-made italic and bold, and this matches them exactly.
import "@fontsource/metropolis/latin-400.css";

/**
 * Kantumruy Pro is the only typeface in the product (Khmer + Latin, variable weight 100–700).
 * next/font downloads it at build time and serves it from this app — no runtime request to Google.
 * The generated fallback face only exists to prevent layout shift for the few ms before the
 * preloaded font file is ready; it is not a design font.
 */
const kantumruy = Kantumruy_Pro({
  subsets: ["khmer", "latin", "latin-ext"],
  style: ["normal", "italic"], // italic is used on the ID card
  variable: "--font-kantumruy",
  display: "swap",
});

/** Moul is used only for formal Khmer titles: printed exam papers and the university's Khmer name on public pages (it matches the registrar's paper forms). */
const moul = Moul({
  subsets: ["khmer"],
  weight: "400",
  variable: "--font-moul",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: appConfig.name, template: `%s · ${appConfig.name}` },
  description: appConfig.description,
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0b0b" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-theme / data-sidebar are corrected by the boot script before paint, hence suppressHydrationWarning.
    <html lang="en" data-theme="light" className={`${kantumruy.variable} ${moul.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: preferencesBootScript }} />
      </head>
      <body>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
