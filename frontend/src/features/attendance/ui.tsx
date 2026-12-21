"use client";

import { Badge } from "@/components/ui";
import { cn } from "@/lib/cn";
import { STATUSES, WEEKDAYS, statusInfo, type AbsenceAlert, type AttendanceClass, type AttendanceStatus } from "./api";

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
    <div className="inline-flex gap-1" role="group" aria-label="Mark">
      {STATUSES.map((s) => (
        <button
          key={s.id}
          type="button"
          title={s.en}
          aria-pressed={value === s.id}
          disabled={disabled}
          onClick={() => value !== s.id && onPick(s.id)}
          className={cn(
            "inline-flex items-center justify-center rounded-md font-bold transition-colors disabled:opacity-50",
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

/** U+E alert: 6 warning, 13 2nd supplementary exam, 16 retake the course. */
export function AlertBadge({ alert }: { alert: AbsenceAlert }) {
  if (!alert) return null;
  const tone = alert.key === "warning" ? "warning" : "danger";
  return (
    <Badge tone={tone} dot>
      {alert.en}
    </Badge>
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

export const scoreText = (score: number | null) => (score === null ? "—" : score.toFixed(2).replace(/\.?0+$/, ""));
