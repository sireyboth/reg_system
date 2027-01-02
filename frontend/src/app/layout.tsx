import type { Metadata, Viewport } from "next";
import { Google_Sans, Kantumruy_Pro, Moul, Poppins } from "next/font/google";
import { appConfig } from "@/config/app";
import { preferencesBootScript } from "@/lib/preferences";
import { AppProviders } from "@/providers/app-providers";
import "./globals.css";
// Metropolis Regular: the ID card typeface. Only the regular face is loaded, on purpose: the cards the
// university already prints use it with browser-made italic and bold, and this matches them exactly.
import "@fontsource/metropolis/latin-400.css";

/**
 * The typefaces of the site: Poppins for English, Google Sans for Khmer (Poppins has no Khmer letters, so the
 * browser takes those from the next font in --font-app, globals.css). next/font downloads them at build time
 * and serves them from this app: no runtime request to Google.
 */
const poppins = Poppins({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-poppins",
  display: "swap",
});
const googleSans = Google_Sans({
  subsets: ["khmer", "latin", "latin-ext"], // Latin is for the student pages; elsewhere Poppins comes first
  variable: "--font-google-sans",
  display: "swap",
  adjustFontFallback: false, // a made-up fallback would come before the Khmer letters
});

/** Khmer on the ID card and the text of printed papers, whose layout was fitted to this font. */
const kantumruy = Kantumruy_Pro({
  subsets: ["khmer", "latin", "latin-ext"],
  style: ["normal", "italic"], // italic is used on the ID card
  variable: "--font-kantumruy",
  display: "swap",
  preload: false,
});

/** Moul: the university's Khmer name beside the logo, and the formal titles of printed papers. */
const moul = Moul({
  subsets: ["khmer"],
  weight: "400",
  variable: "--font-moul",
  display: "swap",
  preload: false,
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
    <html lang="en" data-theme="light" className={`${poppins.variable} ${googleSans.variable} ${kantumruy.variable} ${moul.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: preferencesBootScript }} />
      </head>
      <body>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
