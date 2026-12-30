"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { ChevronLeft } from "@/components/icons";
import { usePublicLang } from "@/components/public";
import { StudentHeaderTools } from "@/components/student";
import { cn } from "@/lib/cn";
import { MonthGrid, WeekStrip } from "./today-calendar";

/** The phone's status bar takes the blue of the page while the sign-in is open, like an installed app. */
function useBlueStatusBar() {
  useEffect(() => {
    const tags = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
    const before = tags.map((tag) => tag.content);
    tags.forEach((tag) => (tag.content = "#2a51d6")); // the top colour of .student-stage
    return () => tags.forEach((tag, i) => (tag.content = before[i]));
  }, []);
}

/**
 * Whole screen for signing in and changing the password: a blue calendar with today in gold, and the form on a
 * sheet over it, from the bottom on a phone and docked on the right on a computer (lg+).
 * On a short phone the week and then the description give way, so the form fits without scrolling.
 */
export function SignInFrame({ title, description, onBack, children }: { title: string; description: string; /** Without it, the arrow goes to /home. */ onBack?: () => void; children: ReactNode }) {
  const { t } = usePublicLang();
  useBlueStatusBar();
  const back = "grid size-11 shrink-0 place-items-center rounded-full text-white transition-colors hover:bg-white/15 active:bg-white/25";

  return (
    <main className="student-stage relative flex flex-1 flex-col overflow-clip text-white lg:flex-row">
      <section className="mx-auto flex w-full max-w-[520px] flex-col px-5 sm:max-w-[600px] pb-11 lg:mx-0 lg:max-w-none lg:flex-1 lg:px-10 lg:pt-4 lg:pb-8 xl:px-14">
        <div className="-mx-2.5 flex h-16 shrink-0 items-center gap-1.5 pr-[104px] max-[359px]:gap-0 max-[359px]:pr-[100px] lg:pr-0">
          {onBack ? (
            <button type="button" onClick={onBack} aria-label={t("Back", "ត្រឡប់")} className={back}>
              <ChevronLeft size={24} aria-hidden="true" />
            </button>
          ) : (
            <Link href="/home" aria-label={t("Home", "ទំព័រដើម")} className={back}>
              <ChevronLeft size={24} aria-hidden="true" />
            </Link>
          )}
          <Brand className="lg:hidden" />
        </div>
        <h1 className="mt-2 text-[25px] leading-[1.55] font-bold text-balance max-[359px]:text-[21px] text-white lg:mt-3 lg:text-[38px] lg:leading-[1.45]">{title}</h1>
        <p className="text-[15px] leading-[1.75] text-[#d5defc] lg:text-lg [@media(max-height:699px)]:max-lg:hidden">{description}</p>
        {/* A tablet held upright has room for the month too. */}
        <WeekStrip className="mt-4 lg:hidden [@media(max-height:599px)]:hidden sm:[@media(min-height:900px)]:hidden" />
        <MonthGrid className="mt-7 hidden min-h-0 flex-1 lg:flex sm:[@media(min-height:900px)]:flex" />
      </section>

      <section className="student-rise relative -mt-6 flex flex-1 flex-col rounded-t-[28px] bg-bg px-5 pt-7 pb-[max(1rem,env(safe-area-inset-bottom))] text-fg lg:m-3 lg:ml-0 lg:w-[460px] lg:flex-none lg:justify-center lg:rounded-[28px] lg:px-11 lg:py-20 xl:w-[500px]">
        <div className="mx-auto w-full max-w-[480px]">
          <Brand large className="mb-9 max-lg:hidden" />
          {children}
        </div>
      </section>

      <div className="absolute top-2.5 right-3 z-10 lg:top-8 lg:right-8">
        <StudentHeaderTools className="size-11 bg-white/15 text-white hover:bg-white/25 lg:bg-surface-muted lg:text-fg lg:hover:bg-surface-hover" />
      </div>
    </main>
  );
}

/** The office's seal and name. */
function Brand({ large = false, className }: { large?: boolean; className?: string }) {
  const { t } = usePublicLang();
  return (
    <div className={cn("flex min-w-0 items-center", large ? "gap-4" : "gap-2.5 max-[359px]:gap-1.5", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
      <img src="/logo-registrar-loader.webp" alt="" className={cn("shrink-0 rounded-full bg-white object-contain", large ? "size-[68px]" : "size-9 p-px")} />
      <p className="min-w-0">
        <b className={cn("block truncate leading-[1.6]", large ? "text-xl" : "text-[15px] max-[359px]:text-[13px]")}>{t("Registrar Office", "ការិយាល័យសិក្សា")}</b>
        <span className={cn("block truncate leading-[1.6]", large ? "text-[15px] text-fg-muted" : "text-xs text-[#d5defc] max-[359px]:text-[10.5px]")}>{t("Western University", "សាកលវិទ្យាល័យវេស្ទើន")}</span>
      </p>
    </div>
  );
}
