"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Icon } from "@/components/icons";
import { Dropdown } from "@/components/ui";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/cn";
import { STATUSES, type AwpStatus } from "./api";
import { shortDate } from "./ui";

export const STATUS_COLORS: Record<AwpStatus, string> = { not_started: "#64748b", in_progress: "#2563eb", done: "#059669", on_hold: "#d97706" };
export const PRIORITY_COLORS: Record<string, string> = { High: "#e11d48", Medium: "#d97706", Low: "#0d9488" };

/** Frosted button tinted with one colour (--c): every clickable value and row button of the plan. */
export const glassPill =
  "inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-xs font-semibold shadow-sm backdrop-blur-md transition hover:-translate-y-px hover:shadow-md focus-visible:outline-2 focus-visible:outline-(--c) " +
  "border-[color-mix(in_srgb,var(--c)_35%,transparent)] bg-[color-mix(in_srgb,var(--c)_14%,var(--surface))] text-[color-mix(in_srgb,var(--c)_72%,var(--fg))]";
export const tint = (color: string) => ({ "--c": color }) as CSSProperties;

const glassPanel = "rounded-2xl border border-white/50 bg-[color-mix(in_srgb,var(--surface)_82%,transparent)] shadow-xl backdrop-blur-xl dark:border-white/10";
const Dot = ({ color }: { color: string }) => <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />;

/** A coloured button that opens its choices; the chosen one is ticked. */
export function PillMenu({ label, value, options, onChange, className }: { label: string; value: string; options: { value: string; label: string; color: string }[]; onChange: (value: string) => void; className?: string }) {
  const chosen = options.find((o) => o.value === value);
  return (
    <Dropdown
      className={cn("min-w-44 p-1.5", glassPanel)}
      items={options.map((o) => ({
        id: o.value,
        label: (
          <span className="flex w-full items-center gap-2 font-medium">
            <Dot color={o.color} />
            {o.label}
            {o.value === value && <Icon icon={Check} size={14} className="ml-auto" />}
          </span>
        ),
        onSelect: () => o.value !== value && onChange(o.value),
      }))}
      trigger={(props) => (
        <button {...props} type="button" aria-label={`${label}: ${chosen?.label ?? "not set"}`} style={tint(chosen?.color ?? "#64748b")} className={cn(glassPill, className)}>
          <Dot color={chosen?.color ?? "#64748b"} />
          {chosen?.label ?? `Set ${label.split(" ")[0].toLowerCase()}`}
          <Icon icon={ChevronDown} size={12} className="ml-auto" />
        </button>
      )}
    />
  );
}

export const statusOptions = STATUSES.map((s) => ({ value: s.id, label: s.label, color: STATUS_COLORS[s.id] }));

const iso = (date: Date) => date.toISOString().slice(0, 10);
const utc = (value: string) => new Date(`${value}T00:00:00Z`);
const monthTitle = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** Click the date, pick a day. Dates are "YYYY-MM-DD" in UTC, so a time zone never shifts the day. */
export function DatePicker({ label, value, min, onChange, placeholder = "Pick a date", className, disabled }: { label: string; value: string; min?: string; onChange: (value: string) => void; placeholder?: ReactNode; className?: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => new Date());
  const year = month.getUTCFullYear();
  const index = month.getUTCMonth();
  // Weeks start on Monday, as on the registrar's calendar.
  const blanks = (new Date(Date.UTC(year, index, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
  const today = iso(new Date());
  const show = (next: boolean) => {
    if (next) setMonth(value ? utc(value) : min ? utc(min) : new Date());
    setOpen(next);
  };
  const move = (by: number) => setMonth(new Date(Date.UTC(year, index + by, 1)));
  const pick = (day: string) => {
    setOpen(false);
    if (day !== value) onChange(day);
  };
  const arrow = "inline-flex size-8 cursor-pointer items-center justify-center rounded-lg hover:bg-surface-active";

  return (
    <Popover open={open} onOpenChange={show}>
      <PopoverTrigger asChild>
        <button type="button" disabled={disabled} aria-label={`${label}: ${value ? shortDate(value) : "not set"}`} style={tint("#4f46e5")} className={cn(glassPill, "disabled:pointer-events-none disabled:opacity-50", className)}>
          <Icon icon={CalendarDays} size={14} />
          {value ? shortDate(value) : placeholder}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className={cn("w-72 p-3", glassPanel)}>
        <div className="mb-2 flex items-center justify-between">
          <button type="button" aria-label="Previous month" className={arrow} onClick={() => move(-1)}>
            <Icon icon={ChevronLeft} size={16} />
          </button>
          <span className="text-sm font-bold">{monthTitle.format(month)}</span>
          <button type="button" aria-label="Next month" className={arrow} onClick={() => move(1)}>
            <Icon icon={ChevronRight} size={16} />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs">
          {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
            <span key={d} className="py-1 font-semibold text-fg-muted">{d}</span>
          ))}
          {Array.from({ length: blanks }, (_, i) => (
            <span key={`blank-${i}`} />
          ))}
          {Array.from({ length: days }, (_, i) => {
            const day = iso(new Date(Date.UTC(year, index, i + 1)));
            return (
              <button
                key={day}
                type="button"
                aria-pressed={day === value}
                disabled={!!min && day < min}
                onClick={() => pick(day)}
                className={cn(
                  "h-8 cursor-pointer rounded-lg tabular-nums hover:bg-primary-soft disabled:pointer-events-none disabled:opacity-30",
                  day === today && "ring-1 ring-primary",
                  day === value && "bg-primary font-bold text-white hover:bg-primary",
                )}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
