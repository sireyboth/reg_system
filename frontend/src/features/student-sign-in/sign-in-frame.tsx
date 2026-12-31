"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ChevronLeft } from "@/components/icons";
import { GLASS_CARD, KbachBackdrop, usePublicLang } from "@/components/public";
import { STUDENT_NAV_SPACE, StudentHeaderTools, useStudentNavHidden } from "@/components/student";
import { cn } from "@/lib/cn";

/** Glass, like the card, for the round buttons at the top. */
const GLASS_ROUND = "size-11 border-white/60 bg-white/55 text-fg backdrop-blur-xl hover:bg-white/80 dark:border-white/20 dark:bg-white/10 dark:hover:bg-white/20";

type Props = {
  /** Shown in both languages: the chosen one large, the other in gold under it. */
  title: { en: string; km: string };
  description: string;
  /** For a step inside a page (changing the password): the arrow closes it and the bottom bar slides away. */
  onBack?: () => void;
  children: ReactNode;
};

/**
 * Whole screen for signing in and changing the password on every student page: the university crest on a glass card
 * over the kbach pattern, in the navy and gold of the printed ID card. The registrar chose this look for all of them
 * (2026-12-31), so it keeps its blue although the pages behind it have none.
 */
export function SignInFrame({ title, description, onBack, children }: Props) {
  const { t } = usePublicLang();
  const nav = !onBack;
  const atHome = usePathname() === "/home"; // nothing to go back to
  useStudentNavHidden(!nav);
  const back = cn("grid place-items-center rounded-full border", GLASS_ROUND);

  return (
    <main data-accent="wu" className={cn("relative isolate flex flex-1 touch-pan-y flex-col px-4 text-fg lg:pb-10", nav ? STUDENT_NAV_SPACE : "pb-8")}>
      <KbachBackdrop />

      <div className="mx-auto flex h-16 w-full max-w-[1120px] shrink-0 items-center">
        {onBack ? (
          <button type="button" onClick={onBack} aria-label={t("Back", "ត្រឡប់")} className={back}>
            <ChevronLeft size={24} aria-hidden="true" />
          </button>
        ) : atHome ? null : (
          <Link href="/home" transitionTypes={["nav-back"]} aria-label={t("Home", "ទំព័រដើម")} className={back}>
            <ChevronLeft size={24} aria-hidden="true" />
          </Link>
        )}
        <StudentHeaderTools className={GLASS_ROUND} />
      </div>

      <div className="exam-rise mx-auto flex w-full max-w-md flex-1 flex-col justify-center">
        {/* `short:` and `tiny:` (globals.css) tighten the card on short screens, so it fits without scrolling. */}
        <div className={cn(GLASS_CARD, "px-5 py-7 sm:p-9 short:py-5 [@media(max-height:700px)]:py-3.5 tiny:py-3.5")}>
          <div className="mb-6 text-center short:mb-4 [@media(max-height:700px)]:mb-2.5 tiny:mb-2">
            <span className="mx-auto mb-4 grid size-24 place-items-center rounded-[28px] bg-white shadow-lg ring-1 ring-border short:mb-2.5 short:size-[72px] short:rounded-[22px] [@media(max-height:700px)]:mb-1 [@media(max-height:700px)]:size-11 [@media(max-height:700px)]:rounded-[14px] tiny:hidden">
              {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
              <img src="/logo_wu.webp" alt="Western University" className="h-16 w-auto short:h-12 [@media(max-height:700px)]:h-8" />
            </span>
            <h1 className="text-[clamp(1.2rem,5.6vw,1.5rem)] leading-[1.6] font-bold text-balance text-fg">{t(title.en, title.km)}</h1>
            <p className="text-sm leading-[1.7] font-semibold text-(--wu-gold) tiny:hidden">{t(title.km, title.en)}</p>
            <p className="mx-auto mt-2 max-w-xs text-sm leading-[1.7] text-balance text-fg-muted short:hidden">{description}</p>
          </div>
          {children}
        </div>
      </div>
    </main>
  );
}
