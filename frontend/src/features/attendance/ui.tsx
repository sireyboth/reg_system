"use client";

import { CircleX, Search } from "@/components/icons";
import { EmptyState } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { DAY_KINDS, STATUSES, WEEKDAYS, statusInfo, type AbsenceAlert, type AttendanceClass, type AttendanceStatus, type DayKind } from "./api";

/** One P / L / E / U cell, coloured like the registrar's sheet. Empty = no mark yet. */
export function MarkLetter({ status, className }: { status: AttendanceStatus | null | undefined; className?: string }) {
  const info = statusInfo(status);
  return (
    <span
      title={info?.en ?? "No mark"}
      className={cn(
        "inline-flex size-6 items-center justify-center rounded-md text-xs font-bold tabular-nums",
        info ? info.className : "text-fg-subtle",
        className,
      )}
    >
      {info?.letter ?? "·"}
    </span>
  );
}

/** Row of P / L / E / U buttons for changing a mark. */
export function StatusPicker({
  value,
  onPick,
  disabled,
  size = "md",
}: {
  value: AttendanceStatus | null;
  onPick: (status: AttendanceStatus) => void;
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  return (
    <div className="inline-flex gap-1 max-sm:flex max-sm:flex-1" role="group" aria-label="Mark">
      {STATUSES.map((s) => (
        <button
          key={s.id}
          type="button"
          title={s.en}
          aria-pressed={value === s.id}
          disabled={disabled}
          onClick={() => value !== s.id && onPick(s.id)}
          className={cn(
            "inline-flex items-center justify-center rounded-md font-bold max-sm:h-10 max-sm:w-auto max-sm:min-w-7 max-sm:flex-1 transition-colors disabled:opacity-50",
            size === "sm" ? "size-7 text-xs" : "size-8 text-sm",
            value === s.id ? cn(s.className, "ring-2 ring-current/40") : "border border-border text-fg-muted hover:bg-surface-muted",
          )}
        >
          {s.letter}
        </button>
      ))}
    </div>
  );
}

/** The registrar's alert colours: yellow, orange, red, and dark red with a cross. Fixed in light and dark mode. */
export const ALERT_COLOURS: Record<NonNullable<AbsenceAlert>["key"], string> = {
  warning: "bg-[#fde047] text-[#422006]",
  second_warning: "bg-[#fb923c] text-[#431407]",
  supplementary_exam: "bg-[#dc2626] text-white",
  retake_course: "bg-[#7f1d1d] text-white",
};

/** U+E alert: 6 warning, 10 2nd warning, 13 2nd supplementary exam, 16 retake the course. */
export function AlertBadge({ alert }: { alert: AbsenceAlert }) {
  if (!alert) return null;
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold", ALERT_COLOURS[alert.key])}>
      {alert.key === "retake_course" && <CircleX className="size-3.5" aria-hidden="true" />}
      {alert.en}
    </span>
  );
}

/** Remark beside the date of a class held outside its schedule. */
export function DayKindBadge({ kind, note, className }: { kind: DayKind | null; note?: string | null; className?: string }) {
  if (!kind) return null;
  return (
    <span title={note ?? undefined} className={cn("inline-flex items-center whitespace-nowrap rounded-full bg-[#fce4d6] px-2 py-0.5 text-xs font-semibold text-[#9a3412]", className)}>
      {DAY_KINDS[kind].en}
    </span>
  );
}

/** The key under the grid and on the session page. */
export function MarkKey() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-fg-muted">
      {STATUSES.map((s) => (
        <span key={s.id} className="inline-flex items-center gap-1.5">
          <MarkLetter status={s.id} />
          {s.en}
        </span>
      ))}
    </div>
  );
}

/** "17:30" -> "5:30 PM". */
export function clock(time: string) {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "5:30 – 8:30 PM", as on the registrar's sheets. */
export function timeRange(start: string, end: string) {
  const [a, b] = [clock(start), clock(end)];
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} – ${b}` : `${a} – ${b}`;
}

/** Local time of an ISO moment, Phnom Penh. */
export const localTime = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Phnom_Penh" }).format(new Date(iso)) : "";

/** Today's date in Phnom Penh, YYYY-MM-DD. */
export const localToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Phnom_Penh" }).format(new Date());

/** "2026-12-24" -> "Thu, 24 Dec 2026". */
export const dayText = (date: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

/** "2026-12-24" -> "24 Dec". */
export const shortDay = (date: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

/** "Make-up: 17 Dec, 24 Dec · Substitute: 2 Jan"; "" when every class was on its normal day. */
export const changedDaysText = (days: { date: string; kind: DayKind }[], label: (kind: DayKind) => string = (k) => DAY_KINDS[k].en) =>
  (Object.keys(DAY_KINDS) as DayKind[])
    .map((k) => ({ k, dates: days.filter((d) => d.kind === k).map((d) => shortDay(d.date)) }))
    .filter(({ dates }) => dates.length)
    .map(({ k, dates }) => `${label(k)}: ${dates.join(", ")}`)
    .join(" · ");

export const weekdayText = (days: number[]) =>
  days
    .slice()
    .sort((a, b) => a - b)
    .map((d) => WEEKDAYS.find((w) => w.id === d)?.short ?? d)
    .join(", ");

/** "Batch 12 · Morning · Year 2 / Sem 1". */
export function classLine(c: AttendanceClass) {
  return [c.batch?.label && `Batch ${c.batch.label}`, c.shift?.label, `Year ${c.year_level} / Sem ${c.semester}`, c.class_group?.label]
    .filter(Boolean)
    .join(" · ");
}

/** Where to go after a class was made: with hand-picked students, straight to picking them. */
export const classPath = (c: AttendanceClass) => `/attendance/classes/${c.id}${c.auto_fill ? "" : "?add=1"}`;

export const scoreText = (score: number | null) => (score === null ? "—" : score.toFixed(2).replace(/\.?0+$/, ""));

/** What the student search needs, the same on every attendance list. */
export type ListedStudent = { name_en: string | null; name_kh: string | null; student_code: string; alert?: AbsenceAlert };

export function matches(s: ListedStudent, search: string) {
  const q = search.trim().toLowerCase();
  return !q || [s.name_en, s.name_kh, s.student_code].some((v) => v?.toLowerCase().includes(q));
}

export function NoMatch() {
  return <EmptyState compact icon={Search} title="No matching students" description="Try another name or ID." />;
}

/** Office only: an Unpaid student scanned. Not a mark, so it counts in no score. */
export function BlockedScan() {
  return (
    <span title="Unpaid: tried to scan" className="inline-flex size-7 items-center justify-center rounded-md border border-danger text-xs font-bold text-danger">
      P<span className="sr-only"> (Unpaid: tried to scan)</span>
    </span>
  );
}

export function UnpaidBadge() {
  // A lecturer is told where to send the student, not why.
  const office = useAuth().can("attendance.create");
  return <span className="inline-flex items-center whitespace-nowrap rounded-full bg-[#7c3aed] px-2 py-0.5 text-xs font-semibold text-white">{office ? "Unpaid · see Registrar" : "Visit Registrar's Office"}</span>;
}

/** Row colour of a student, by their mark. Unpaid has its own, so it is never read as Unexcused. */
export const rowTint = (status: AttendanceStatus | null, unpaid: boolean) =>
  unpaid
    ? "bg-[#ede9fe] dark:bg-[#2e1065]"
    : status === "present"
      ? "bg-success-soft/50"
      : status === "late"
        ? "bg-info-soft/50"
        : status === "excused"
          ? "bg-warning-soft/50"
          : status === "unexcused"
            ? "bg-danger-soft/50"
            : "";
