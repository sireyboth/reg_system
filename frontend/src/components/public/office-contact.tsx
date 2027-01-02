"use client";

import { Send } from "@/components/icons";
import { cn } from "@/lib/cn";
import { usePublicLang } from "./public-language";
import { useStudentPass } from "./student-pass";

type OfficeTelegram = { display: string; url: string };

/** The Registrar's Office's Telegram (by phone number): t.me/+<phone> opens the chat in the app or in Telegram Web. */
export const OFFICE_TELEGRAM: OfficeTelegram = { display: "096 8000 113", url: "https://t.me/+855968000113" };

/** Campuses with their own number, by campus code (Academic Setup). Every other campus uses OFFICE_TELEGRAM (registrar, 2026-12-31). */
const CAMPUS_TELEGRAM: Record<string, OfficeTelegram> = {
  SMC: { display: "096 8000 117", url: "https://t.me/+855968000117" },
};

export const officeTelegramOf = (campusCode: string | null | undefined): OfficeTelegram => CAMPUS_TELEGRAM[campusCode?.trim().toUpperCase() ?? ""] ?? OFFICE_TELEGRAM;

/** The number of the student who signed in on this phone (/home); the main number when nobody did. */
export function useOfficeTelegram(): OfficeTelegram {
  return officeTelegramOf(useStudentPass()?.campus);
}

/** Button that opens a Telegram chat with the Registrar's Office. */
export function OfficeTelegramLink({ compact = false, telegram = OFFICE_TELEGRAM, label = "Telegram" }: { compact?: boolean; telegram?: OfficeTelegram; label?: string }) {
  return (
    <a
      href={telegram.url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "inline-flex items-center gap-2 rounded-full border border-border bg-surface font-semibold text-fg tabular-nums shadow-xs",
        "transition-[transform,box-shadow,background-color] duration-200 ease-out hover:-translate-y-px hover:bg-surface-hover hover:shadow-md active:translate-y-0",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg",
        compact ? "py-1 pr-3 pl-1 text-xs" : "py-1.5 pr-4 pl-1.5 text-sm",
      )}
    >
      {/* Telegram's blue, so students recognise where the button takes them. */}
      <span className={cn("grid shrink-0 place-items-center rounded-full bg-[#229ED9] text-white", compact ? "size-6" : "size-7")}>
        <Send size={compact ? 12 : 14} aria-hidden="true" className="-translate-x-px" />
      </span>
      <span className="leading-[1.7]">
        {label} <span className="text-fg-subtle">·</span> <span className="whitespace-nowrap">{telegram.display}</span>
      </span>
    </a>
  );
}

/** For students: their campus's number, or both numbers with the campus names while the campus is not known (before signing in). */
export function StudentTelegramLinks({ compact, className }: { compact?: boolean; className?: string }) {
  const { t } = usePublicLang();
  const pass = useStudentPass();
  return (
    <div className={cn("flex flex-wrap items-center justify-center gap-2", className)}>
      {pass?.campus ? (
        <OfficeTelegramLink compact={compact} telegram={officeTelegramOf(pass.campus)} />
      ) : (
        <>
          <OfficeTelegramLink compact={compact} telegram={officeTelegramOf("SMC")} label={t("Steung Mean Chey", "ស្ទឹងមានជ័យ")} />
          <OfficeTelegramLink compact={compact} label={t("Other campuses", "សាខាផ្សេងទៀត")} />
        </>
      )}
    </div>
  );
}

/** Who to ask for help. The office's name is always in both languages, whatever the page language is. `student`: by campus. */
export function OfficeContact({ student = false, className }: { student?: boolean; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center gap-2.5 text-center", className)}>
      <p className="flex flex-wrap items-baseline justify-center gap-x-2 text-sm font-semibold">
        <span className="uppercase tracking-wide">Registrar&apos;s Office</span>
        <span lang="km" className="leading-[1.8]">ការិយាល័យសិក្សា</span>
      </p>
      {student ? <StudentTelegramLinks /> : <OfficeTelegramLink />}
    </div>
  );
}
