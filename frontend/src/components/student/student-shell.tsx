"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft } from "@/components/icons";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { PublicLanguageButton, usePublicLang } from "@/components/public/public-language";
import { cn } from "@/lib/cn";

/** Width of the content: one column on a phone or tablet, wide enough for two columns on a computer (lg+). */
export const STUDENT_WIDTH = "mx-auto w-full max-w-[640px] lg:max-w-[1120px]";

/** Frame of the student pages: bars go edge to edge, the content keeps STUDENT_WIDTH. Used once, by (student)/layout.tsx. */
export function StudentShell({ children }: { children: ReactNode }) {
  return (
    <div data-accent="office" className="flex min-h-dvh flex-col overflow-x-clip bg-bg text-base text-fg">
      {children}
    </div>
  );
}

const ROUND = "grid size-[46px] shrink-0 place-items-center rounded-full bg-surface-muted text-[15px] font-bold text-fg hover:bg-surface-hover";

/** Light / dark and language, on the right of every student header. */
export function StudentHeaderTools({ className }: { className?: string }) {
  const { t } = usePublicLang();
  return (
    <div className="ml-auto flex shrink-0 gap-2">
      <ThemeToggle label={t("Change light or dark", "ប្តូរពណ៌ភ្លឺ ឬងងឹត")} hint={t("Light or dark", "ភ្លឺ ឬងងឹត")} size={22} className={cn(ROUND, className)} />
      <PublicLanguageButton className={cn(ROUND, className)} />
    </div>
  );
}

/** Sticky title bar with a back arrow: to the home page, or `onBack` for a screen inside a page. */
export function StudentHeader({ title, onBack }: { title: string; onBack?: () => void }) {
  const { t } = usePublicLang();
  const back = "grid size-[46px] shrink-0 place-items-center rounded-full hover:bg-surface-hover";
  return (
    <header className="public-appbar sticky top-0 z-20">
      <div className={cn(STUDENT_WIDTH, "flex items-center gap-2 px-3 py-2.5 lg:px-6")}>
        {onBack ? (
          <button type="button" onClick={onBack} aria-label={t("Back", "ត្រឡប់")} className={back}>
            <ChevronLeft size={24} aria-hidden="true" />
          </button>
        ) : (
          <Link href="/home" aria-label={t("Home", "ទំព័រដើម")} className={back}>
            <ChevronLeft size={24} aria-hidden="true" />
          </Link>
        )}
        <h1 className="min-w-0 truncate text-lg leading-[1.7] font-bold">{title}</h1>
        <StudentHeaderTools />
      </div>
    </header>
  );
}

export function StudentBody({ children }: { children: ReactNode }) {
  return <main className={cn(STUDENT_WIDTH, "flex-1 px-4 pt-5 pb-8 lg:px-8 lg:pt-9 lg:pb-14")}>{children}</main>;
}
