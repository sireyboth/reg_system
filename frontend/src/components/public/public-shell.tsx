import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { PublicFooter } from "./public-footer";
import { PublicLanguageToggle } from "./public-language";

/**
 * Frame of every public (no-login) student page: backdrop, app bar (logo, language, theme), centered
 * column and PublicFooter (the Registrar's Office and its Telegram). Used once, by
 * src/app/(public)/layout.tsx. Sets data-accent="wu" (the "midnight & champagne" palette, see
 * globals.css 5c) so all public pages share one look.
 */
export function PublicShell({ children }: { children: ReactNode }) {
  return (
    // group/shell: a page that renders a `.public-wide` block widens the app bar and column on a
    // computer (lg+), so it can use two columns instead of a narrow strip in the middle of the screen.
    // overflow-x-clip: nothing wider than the screen can make the page slide sideways on a phone
    // (clip, not hidden, so the sticky app bar keeps working).
    <div data-accent="wu" className="group/shell relative isolate flex min-h-dvh flex-col overflow-x-clip">
      <div className="public-backdrop" aria-hidden="true" />

      {/* App bar: sticks to the top like a phone app's title bar. */}
      <header className="public-appbar sticky top-0 z-30 print:hidden">
        <div className="public-gold-line" aria-hidden="true" />
        <div className="mx-auto flex h-14 w-full max-w-lg items-center gap-3 px-4 landscape-phone:group-has-[.public-landscape-wide]/shell:max-w-4xl lg:group-has-[.public-wide]/shell:max-w-6xl lg:group-has-[.public-wide]/shell:px-8">
          {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
          <img src="/logo_wu.webp" alt="Western University logo" className="h-9 w-auto" />
          {/* Both lines centred on each other, so the English name sits under the middle of the Khmer one. */}
          <div className="flex min-w-0 flex-col items-center text-center leading-tight">
            {/* The university's official name, Khmer above English, the same in both page languages. */}
            {/* Moul, the formal Khmer title face (as on the registrar's paper forms). */}
            <p className="max-w-full truncate font-[family-name:var(--font-moul)] text-sm font-normal leading-[1.9]">សាកលវិទ្យាល័យវេស្ទើន</p>
            <p className="max-w-full truncate text-xs font-semibold uppercase tracking-[0.18em] text-fg-muted">Western University</p>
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

      {/* Phone-width column, so every public page feels like the same app; a `.public-wide` page gets
          a wide column on a computer (lg+), and a `.public-landscape-wide` page on a phone held
          sideways (globals.css variant), where it shows two columns. */}
      <main className="mx-auto w-full max-w-lg flex-1 px-4 pt-6 pb-10 landscape-phone:has-[.public-landscape-wide]:max-w-4xl lg:has-[.public-wide]:max-w-6xl lg:has-[.public-wide]:px-8 lg:has-[.public-wide]:pt-12">
        {children}
      </main>

      <PublicFooter />
    </div>
  );
}

/** Glassy raised card used for the main block of a public page. */
export function PublicCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`public-card p-5 sm:p-6 ${className}`}>{children}</div>;
}
