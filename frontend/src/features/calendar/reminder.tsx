"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bell, CalendarDays, ChevronRight, Icon } from "@/components/icons";
import { Button, Modal } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { CALENDAR_SEEN_KEY } from "@/lib/auth/redirect";
import { useAuth } from "@/providers/auth-provider";
import { calendarApi } from "./api";
import { awpApi, type UnitAlert } from "@/features/awp/api";
import { MyActivitiesAlert, WorkPlanNotes } from "@/features/awp/reminder-list";
import { dateText, daysBetween, eventName, groupText, holidayEvent, KINDS, todayIso, whenText } from "./events";
import { DayList, MonthGrid } from "./month-view";

/** How far ahead the reminder looks. */
const DAYS_AHEAD = 14;

/** Cambodia's seasons, for the look of the reminder: it follows the month of the next date. */
const seasonOf = (month: number) => {
  if (month === 4) return { id: "khmer", en: "Khmer New Year season", km: "រដូវចូលឆ្នាំខ្មែរ" };
  if (month === 3 || month === 5) return { id: "hot", en: "Hot season", km: "រដូវក្តៅ" };
  if (month >= 6 && month <= 10) return { id: "rain", en: "Rainy season", km: "រដូវវស្សា" };
  return { id: "cool", en: "Cool season", km: "រដូវរងារ" };
};

const seen = () => {
  try {
    return sessionStorage.getItem(CALENDAR_SEEN_KEY) !== null;
  } catch {
    return false;
  }
};

/**
 * Pops up after sign-in: the coming calendar dates for the office (whoever may change the calendar), and the
 * work plan activities for whoever may read REG-AWP. Never for lecturers. Once closed it stays closed in this
 * tab until the next sign-in.
 */
export function CalendarReminder() {
  const { status, can, user } = useAuth();
  const calendar = can("attendance.create");
  const plan = can("awp.view");
  if (status !== "authenticated" || user?.is_lecturer || (!calendar && !plan)) return null;
  return <Reminder calendar={calendar} plan={plan} />;
}

function Reminder({ calendar, plan }: { calendar: boolean; plan: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(() => !seen());
  // A reminder only: if something cannot load, say nothing about it. Its own page shows the error.
  const request = useRequest((signal) => calendarApi.all(signal), "calendar-reminder", { enabled: open && calendar });
  const alerts = useRequest((signal) => awpApi.alerts(signal), "awp-reminder", { enabled: open && plan });

  // Wait for both, so the window does not change under the reader.
  if (!open || request.loading || alerts.loading) return null;

  const units: UnitAlert[] = alerts.data?.units ?? [];
  const mine = alerts.data?.mine ?? [];
  const planDates = alerts.data?.calendar ?? [];
  const { data, holidays, batches } = request.data ?? { data: [], holidays: [], batches: [] };
  const today = todayIso();
  const events = [...data, ...holidays.map(holidayEvent)];
  const byDay = Map.groupBy(events, (e) => e.date);
  const coming = [...byDay.keys()].filter((date) => date >= today).sort();
  if (!coming.length && !units.length && !mine.length && !planDates.length) return null; // nothing to remind about

  const soon = coming.filter((date) => daysBetween(today, date) <= DAYS_AHEAD);
  const codes = new Map(batches.map((b) => [b.id, b.code]));
  const next: string | undefined = coming[0];
  const left = next ? daysBetween(today, next) : 0;
  // The grid marks the whole month; the list keeps to what is still ahead.
  const comingPlan = planDates.filter((a) => a.date >= today && daysBetween(today, a.date) <= DAYS_AHEAD);
  const marked = new Set(planDates.map((a) => a.date));
  const urgent = !!next && left <= 3; // the same 3 days ahead as the Telegram reminder
  const season = seasonOf(Number((next ?? today).slice(5, 7)));
  // The same event of several batches is named once.
  const names = [...new Map((next ? byDay.get(next)! : []).map((e) => [eventName(e), e.kind])).entries()];

  const close = () => {
    try {
      sessionStorage.setItem(CALENDAR_SEEN_KEY, "1");
    } catch {
      /* private mode: it shows again after a reload */
    }
    setOpen(false);
  };
  const goTo = (href: string) => {
    close();
    router.push(href);
  };
  const openCalendar = () => goTo("/academic-calendar");

  return (
    <Modal
      open
      size="xl"
      className={`reminder-glass season-${season.id}`}
      title={
        <span className="flex items-center gap-3">
          <span className="relative grid size-11 shrink-0 place-items-center">
            <span aria-hidden className={cn("absolute inset-0 rounded-full opacity-40 motion-safe:animate-ping", urgent ? "bg-cal-exam" : "bg-primary")} />
            <span className={cn("relative grid size-11 place-items-center rounded-full text-white shadow-md", urgent ? "bg-cal-exam" : "bg-primary text-primary-fg")}>
              <Icon icon={Bell} size={22} className="reminder-bell" />
            </span>
          </span>
          {next ? "Academic calendar reminder" : "Work plan reminder"}
        </span>
      }
      description={
        !next
          ? "Activities that are due soon or overdue."
          : soon.length
            ? `${soon.length} ${soon.length === 1 ? "day has" : "days have"} something coming in the next ${DAYS_AHEAD} days.`
            : `Nothing in the next ${DAYS_AHEAD} days.`
      }
      onClose={close}
      footer={
        <>
          <Button variant="outline" onClick={close}>Close</Button>
          {(units.length > 0 || mine.length > 0 || planDates.length > 0) && (
            <Button variant={next ? "outline" : "primary"} onClick={() => goTo("/awp")}>
              Open work plan
            </Button>
          )}
          {next && <Button leftIcon={CalendarDays} onClick={openCalendar}>Open calendar</Button>}
        </>
      }
    >
      {mine.length > 0 && <MyActivitiesAlert items={mine} onUnit={(unit) => goTo(`/awp/unit/${unit}`)} />}
      {next && (
        <>
      <button
        type="button"
        onClick={openCalendar}
        className={cn(
          "reminder-hero relative mb-5 flex w-full items-center gap-4 overflow-hidden rounded-2xl border p-4 text-left motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-500",
          urgent && "ring-2 ring-cal-exam/60",
        )}
      >
        {/* Snow, petals, sun motes or rain, by season (globals.css). */}
        <span aria-hidden className="reminder-weather">
          {Array.from({ length: 14 }, (_, i) => (
            <i key={i} style={{ left: `${(i * 29 + 7) % 100}%`, animationDelay: `${-(i * 0.73).toFixed(2)}s` }} />
          ))}
        </span>
        <span className={cn("relative grid size-20 shrink-0 place-items-center rounded-2xl text-center shadow-md", urgent ? "bg-cal-exam text-white" : "bg-primary text-primary-fg")}>
          <span>
            <span className={cn("block font-bold leading-none tabular-nums", left ? "text-3xl" : "text-lg")}>{left || "Today"}</span>
            {left > 0 && <span className="text-xs font-semibold uppercase">{left === 1 ? "day left" : "days left"}</span>}
          </span>
        </span>
        <span className="relative min-w-0 flex-1">
          <span className="mb-1 inline-block rounded-full bg-surface/70 px-2.5 text-xs font-bold leading-5 backdrop-blur">
            {season.en} · {season.km}
          </span>
          <span className="block text-xs font-bold uppercase tracking-wide text-fg-muted">
            {urgent ? "Act soon" : "Next up"} · {dateText(next, "en", { weekday: "long", day: "numeric", month: "long" })} · {whenText(today, next)}
          </span>
          {names.slice(0, 3).map(([name, kind]) => (
            <span key={name} className="mt-1 flex items-center gap-2 text-lg font-bold leading-snug">
              <span className={cn("size-2.5 shrink-0 rounded-full", KINDS[kind].dot)} />
              {name}
            </span>
          ))}
          {names.length > 3 && <span className="text-sm text-fg-muted">and {names.length - 3} more</span>}
        </span>
        <Icon icon={ChevronRight} size={20} className="relative shrink-0 text-fg-muted" />
      </button>
        </>
      )}
      {(next || planDates.length > 0) && (
        <div className="reminder-list grid items-start gap-5 md:grid-cols-[18rem_minmax(0,1fr)]">
          <div className="hidden md:block">
            <p className="mb-2 font-bold">{dateText(today, "en", { month: "long", year: "numeric" })}</p>
            {/* Without access to the academic calendar there is nothing there to open. */}
            <MonthGrid month={today.slice(0, 7)} today={today} byDay={byDay} marked={marked} onDay={calendar ? openCalendar : () => goTo("/awp")} />
            {marked.size > 0 && <p className="mt-2 text-xs text-fg-muted">■ Work plan start or due date</p>}
          </div>
          {/* Short, with its own scroll bar, so the work plan below shows as soon as the window opens. */}
          <div className="max-h-72 min-w-0 overflow-y-auto">
            {next && (
              <DayList
                days={soon.length ? soon : coming.slice(0, 1)}
                byDay={byDay}
                today={today}
                label={(e) => (e.kind === "holiday" ? "Holiday" : groupText(e, codes.get(e.batch_id) ?? "?"))}
                onDay={openCalendar}
              />
            )}
          </div>
        </div>
      )}
      {(comingPlan.length > 0 || units.some((u) => u.overdue > 0)) && (
        <WorkPlanNotes units={units} dates={comingPlan} today={today} onUnit={(unit) => goTo(`/awp/unit/${unit}`)} />
      )}
    </Modal>
  );
}
