"use client";

import { usePublicLang } from "@/components/public";
import { cn } from "@/lib/cn";
import { todayIso } from "@/features/calendar/events";
import { WEEKDAYS } from "@/features/calendar/student-month-view";
import { KHMER_MONTHS } from "@/features/exams/roster-sheet";

const DAY = 86_400_000;
const TODAY = "student-today bg-[#f3c52b] font-bold text-[#14285a]";

/** This week with today in gold: the phone and tablet version of MonthGrid. Decoration, so hidden from screen readers. */
export function WeekStrip({ className }: { className?: string }) {
  const { t } = usePublicLang();
  const today = Date.parse(todayIso());
  const column = (new Date(today).getUTCDay() + 6) % 7; // weeks start on Monday
  return (
    <div aria-hidden="true" className={cn("grid grid-cols-7", className)}>
      {WEEKDAYS.map(([en, km], i) => (
        <span key={i} className={cn("mx-auto flex h-[58px] w-full max-w-11 flex-col items-center justify-center rounded-[14px]", i === column ? TODAY : i < column ? "text-white/60" : "text-white")}>
          <span className="text-xs leading-[1.7]">{t(en, km)}</span>
          <span className="text-[17px] leading-[1.3] font-bold tabular-nums">{new Date(today + (i - column) * DAY).getUTCDate()}</span>
        </span>
      ))}
    </div>
  );
}

/** This month as a wall calendar that fills the space it is given, for computer screens. */
export function MonthGrid({ className }: { className?: string }) {
  const { t, lang } = usePublicLang();
  const [year, month, day] = todayIso().split("-").map(Number);
  const size = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const cells = Math.ceil((lead + size) / 7) * 7;
  const name = lang === "km" ? KHMER_MONTHS[month - 1] : new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(Date.UTC(year, month - 1, 1));
  return (
    <div aria-hidden="true" className={cn("flex-col", className)}>
      <p className="mb-3 text-xl leading-[1.6] font-bold">
        {name} <span className="font-normal text-[#c9d5fb] tabular-nums">{year}</span>
      </p>
      <div className="grid grid-cols-7 pb-1 text-sm leading-[2] text-[#c9d5fb]">
        {WEEKDAYS.map(([en, km], i) => (
          <span key={i} className="pl-3">
            {t(en, km)}
          </span>
        ))}
      </div>
      <div className="grid flex-1 auto-rows-[minmax(44px,1fr)] grid-cols-7">
        {Array.from({ length: cells }, (_, i) => {
          const n = i - lead + 1;
          const inMonth = n >= 1 && n <= size;
          return (
            <span key={i} className="border-t border-white/15 p-1">
              {inMonth && (
                <span className={cn("block h-full rounded-xl px-2 pt-1 text-lg leading-[1.5] tabular-nums", n === day ? TODAY : n < day ? "text-white/55" : "text-white")}>{n}</span>
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}
