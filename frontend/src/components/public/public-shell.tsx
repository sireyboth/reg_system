import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { PublicFooter } from "./public-footer";
import { PublicLanguageToggle, T } from "./public-language";

/**
 * Frame of every public (no-login) student page: backdrop, app bar (logo, language, theme), centered
 * column and PublicFooter (office help line + the ROUMDOUL credit). Used once, by
 * src/app/(public)/layout.tsx. Sets data-accent="wu" (the "midnight & champagne" palette, see
 * globals.css 5c) so all public pages share one look.
 */
export function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div data-accent="wu" className="relative isolate flex min-h-dvh flex-col">
      <div className="public-backdrop" aria-hidden="true" />

      {/* App bar: sticks to the top like a phone app's title bar. */}
      <header className="public-appbar sticky top-0 z-30 print:hidden">
        <div className="public-gold-line" aria-hidden="true" />
        <div className="mx-auto flex h-14 w-full max-w-lg items-center gap-3 px-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
          <img src="/logo_wu.webp" alt="Western University logo" className="h-9 w-auto" />
          <div className="min-w-0 leading-tight">
            {/* The university name stays as on the logo; the office name follows the language. */}
            <p className="truncate text-sm font-bold tracking-tight">Western University</p>
            <p className="truncate text-xs text-fg-muted">
              <T en="Registration Office" km="ការិយាល័យចុះឈ្មោះ" />
            </p>
          </div>
          {/* Language, then the same light / dark switch as the staff app; both remembered on this device. */}
          <div className="ml-auto flex items-center gap-2">
            <PublicLanguageToggle />
            <span className="rounded-full border border-border bg-surface/70">
              <ThemeToggle />
            </span>
          </div>
        </div>
      </header>

      {/* Phone-width column, also on a computer, so every public page feels like the same app. */}
      <main className="mx-auto w-full max-w-lg flex-1 px-4 pt-6 pb-10">{children}</main>

      <PublicFooter />
    </div>
  );
}

/** Glassy raised card used for the main block of a public page. */
export function PublicCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`public-card p-5 sm:p-6 ${className}`}>{children}</div>;
}
