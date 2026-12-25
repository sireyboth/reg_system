"use client";

import type { ReactNode } from "react";
import { GraduationCap, LogOut } from "@/components/icons";
import { PublicBottomBar, usePublicLang } from "@/components/public";
import { ButtonLink, IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { STATUSES, type phoneToken, type Totals } from "./api";

export type Phone = NonNullable<ReturnType<typeof phoneToken.load>>;

/**
 * Frame of the student's pages once signed in: who you are on top. There is no way back to checking in from
 * here on purpose: that always starts with a scan of the code on the lecturer's screen.
 */
export function StudentApp({ phone, reportLink = false, onSignOut, children }: { phone: Phone; reportLink?: boolean; onSignOut: () => void; children: ReactNode }) {
  const { t } = usePublicLang();
  const name = t(phone.name_en || phone.name_kh || "", phone.name_kh || phone.name_en || "") || phone.student_code;
  return (
    <div
      className={cn(
        "public-no-footer flex flex-col gap-4",
        // The scan answer fills the screen exactly: 7.75rem = the shell's app bar and column padding,
        // the bottom padding = the rest of the fixed bottom bar.
        reportLink && "min-h-[calc(100dvh-7.75rem)] pb-[calc(3rem+env(safe-area-inset-bottom))] [&>.public-card]:flex-1 [&>.public-card]:justify-center",
      )}
    >
      <header className="flex items-center gap-3">
        <span className="public-icon size-11 shrink-0 rounded-full text-base font-bold" aria-hidden="true">
          {(phone.name_en || phone.student_code).charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-bold leading-snug">{name}</p>
          <p className="text-sm tabular-nums text-fg-muted">{phone.student_code}</p>
        </div>
        <IconButton icon={LogOut} label={t("Sign out", "ចាកចេញ")} onClick={onSignOut} className="size-11 rounded-full text-fg-muted" />
      </header>

      {children}

      {reportLink && (
        <PublicBottomBar>
          <ButtonLink href="/attendance-report" variant="outline" size="lg" fullWidth leftIcon={GraduationCap} className="h-12 rounded-2xl text-base font-semibold">
            {t("My report card", "របាយការណ៍សិក្សារបស់ខ្ញុំ")}
          </ButtonLink>
        </PublicBottomBar>
      )}
    </div>
  );
}

/** P / L / E / U of one subject. */
export function MarkCounts({ totals }: { totals: Totals }) {
  const { t } = usePublicLang();
  const kh = { present: "វត្តមាន", late: "យឺត", excused: "មានច្បាប់", unexcused: "ឥតច្បាប់" };
  return (
    <ul className="grid grid-cols-4 gap-2 text-center">
      {STATUSES.map((s) => (
        <li key={s.id} className={cn("rounded-2xl px-1 py-2.5", s.className)}>
          <p className="text-xl font-bold leading-tight tabular-nums">{totals[s.id]}</p>
          <p className="text-xs leading-snug">{t(s.en, kh[s.id])}</p>
        </li>
      ))}
    </ul>
  );
}
