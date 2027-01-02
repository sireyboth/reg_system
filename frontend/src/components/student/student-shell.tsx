"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft, LogOut } from "@/components/icons";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { PublicLanguageButton, usePublicLang } from "@/components/public/public-language";
import { cn } from "@/lib/cn";
import { StudentNav, useStudentNavHidden } from "./student-nav";

/** Width of the content: one column on a phone or tablet, wide enough for two columns on a computer (lg+). */
export const STUDENT_WIDTH = "mx-auto w-full max-w-[640px] lg:max-w-[1120px]";

/** Room under the content for the floating bottom bar (StudentNav). */
export const STUDENT_NAV_SPACE = "pb-[calc(6.5rem+env(safe-area-inset-bottom))]";

/** Frame of the student pages: bars go edge to edge, the content keeps STUDENT_WIDTH. Used once, by (student)/layout.tsx. */
export function StudentShell({ children }: { children: ReactNode }) {
  return (
    <div data-accent="office" className="flex min-h-dvh flex-col overflow-x-clip text-base">
      {children}
      <StudentNav />
    </div>
  );
}

const ROUND = "grid size-[46px] shrink-0 place-items-center rounded-full border border-border bg-surface text-[15px] font-bold text-fg hover:bg-surface-hover";

/** Light / dark and language, on the right of every student header. `onSignOut` adds a Sign out button (no room on the smallest phones). */
export function StudentHeaderTools({ className, onSignOut }: { className?: string; onSignOut?: () => void }) {
  const { t } = usePublicLang();
  return (
    <div className="ml-auto flex shrink-0 gap-2">
      <ThemeToggle label={t("Change light or dark", "ប្តូរពណ៌ភ្លឺ ឬងងឹត")} hint={t("Light or dark", "ភ្លឺ ឬងងឹត")} size={22} className={cn(ROUND, className)} />
      <PublicLanguageButton className={cn(ROUND, className)} />
      {onSignOut && (
        <button type="button" onClick={onSignOut} aria-label={t("Sign out", "ចាកចេញ")} title={t("Sign out", "ចាកចេញ")} className={cn(ROUND, className, "max-[359px]:hidden")}>
          <LogOut size={21} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** Sticky title bar with a back arrow: to the home page, or `onBack` for a screen inside a page. */
export function StudentHeader({ title, onBack }: { title: string; onBack?: () => void }) {
  const { t } = usePublicLang();
  const back = cn(ROUND, "min-[360px]:mr-1");
  return (
    <header className="public-appbar sticky top-0 z-20">
      <div className={cn(STUDENT_WIDTH, "flex items-center gap-2 px-3 py-2.5 lg:px-6")}>
        {onBack ? (
          <button type="button" onClick={onBack} aria-label={t("Back", "ត្រឡប់")} className={back}>
            <ChevronLeft size={24} aria-hidden="true" />
          </button>
        ) : (
          <Link href="/home" transitionTypes={["nav-back"]} aria-label={t("Home", "ទំព័រដើម")} className={back}>
            <ChevronLeft size={24} aria-hidden="true" />
          </Link>
        )}
        <h1 className="min-w-0 truncate text-lg max-[359px]:text-[15px] leading-[1.7] font-bold">{title}</h1>
        <StudentHeaderTools />
      </div>
    </header>
  );
}

/** `nav`: keep the bottom bar, for the main screen of a page. A screen inside a page has only the back arrow. */
export function StudentBody({ nav = false, children }: { nav?: boolean; children: ReactNode }) {
  useStudentNavHidden(!nav);
  return <main className={cn(STUDENT_WIDTH, "flex-1 px-4 pt-4 lg:px-8 lg:pt-9 lg:pb-14", nav ? STUDENT_NAV_SPACE : "pb-8")}>{children}</main>;
}
