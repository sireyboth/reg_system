"use client";

import { useId, useLayoutEffect, type CSSProperties, type ReactNode } from "react";
import { Icon, type IconComponent } from "@/components/icons";
import { useActiveInView } from "@/hooks/use-active-in-view";
import { useTitleInBar } from "@/hooks/use-title-in-bar";
import { cn } from "@/lib/cn";

/**
 * Shared visual pieces of the exam pages. The colours come from the exam accent in globals.css
 * ("5b. EXAM MODULE ACCENT"), switched on by useExamAccent while an exam page is open.
 */

/** Turns on the exam accent (indigo/violet primary) for the whole document while mounted. */
export function useExamAccent() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-accent", "exam");
    return () => root.removeAttribute("data-accent");
  }, []);
}

export type Tone = "indigo" | "blue" | "green" | "orange" | "purple" | "rose" | "cyan";

/** CSS colour for a tone. */
export const toneColor: Record<Tone, string> = {
  indigo: "var(--exam-1)",
  blue: "var(--chart-blue)",
  green: "var(--chart-green)",
  orange: "var(--chart-orange)",
  purple: "var(--chart-purple)",
  rose: "var(--chart-rose)",
  cyan: "var(--exam-4)",
};

const SUBJECT_TONES: Tone[] = ["blue", "purple", "green", "orange", "rose", "cyan", "indigo"];

/** A stable colour per subject name, so the same subject looks the same on every day of the board. */
export function subjectTone(name: string): Tone {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return SUBJECT_TONES[Math.abs(h) % SUBJECT_TONES.length];
}

export const toneStyle = (tone: Tone) => ({ "--tone": toneColor[tone] }) as CSSProperties;

/** Square icon badge tinted with a tone. */
export function ToneIcon({ icon, tone, size = "md", className }: { icon: IconComponent; tone: Tone; size?: "sm" | "md" | "lg"; className?: string }) {
  const box = size === "sm" ? "size-8 rounded-lg" : size === "lg" ? "size-12 rounded-2xl" : "size-10 rounded-xl";
  const glyph = size === "sm" ? 16 : size === "lg" ? 22 : 19;
  return (
    <span
      style={toneStyle(tone)}
      className={cn(
        "inline-grid shrink-0 place-items-center bg-[color-mix(in_srgb,var(--tone)_14%,transparent)] text-(--tone) ring-1 ring-inset ring-[color-mix(in_srgb,var(--tone)_22%,transparent)]",
        box,
        className,
      )}
    >
      <Icon icon={icon} size={glyph} />
    </span>
  );
}

/** Card title with a tinted icon in front. */
export function CardHeading({ icon, tone = "indigo", children }: { icon: IconComponent; tone?: Tone; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2.5">
      <ToneIcon icon={icon} tone={tone} size="sm" />
      {children}
    </span>
  );
}

/** Thin progress bar in a tone. */
export function ProgressBar({ value, max, tone = "indigo", label }: { value: number; max: number; tone?: Tone; label?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className="exam-bar" style={toneStyle(tone)} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Big number card with a tinted icon and an optional progress bar ("12 of 40"). */
export function StatCard({
  icon,
  tone,
  label,
  value,
  of,
  hint,
  format,
  delay = 0,
}: {
  icon: IconComponent;
  tone: Tone;
  label: string;
  value: number;
  /** When set, shows "of N" and a progress bar. */
  of?: number;
  hint?: string;
  /** How to show the value, e.g. as money. Default: a plain number. */
  format?: (value: number) => string;
  delay?: number;
}) {
  const pct = of ? Math.round((value / of) * 100) : null;
  return (
    <div className="exam-stat exam-rise p-3.5 sm:p-5" style={{ ...toneStyle(tone), animationDelay: `${delay}ms` }}>
      <div className="flex items-start justify-between gap-2 sm:gap-3 max-sm:[&>span]:size-8 max-sm:[&>span]:rounded-lg">
        <div className="min-w-0">
          <p className="text-[13px] text-fg-muted">{label}</p>
          <p className="mt-1 flex items-baseline gap-1.5">
            <span className="text-[28px] font-bold leading-none tracking-tight tabular-nums">{format ? format(value) : value.toLocaleString()}</span>
            {of !== undefined && <span className="text-sm text-fg-muted tabular-nums">/ {of.toLocaleString()}</span>}
          </p>
        </div>
        <ToneIcon icon={icon} tone={tone} />
      </div>
      {of !== undefined ? (
        <div className="mt-4 flex items-center gap-2">
          <div className="flex-1">
            <ProgressBar value={value} max={of} tone={tone} label={label} />
          </div>
          <span className="text-xs font-semibold tabular-nums" style={{ color: toneColor[tone] }}>
            {pct ?? 0}%
          </span>
        </div>
      ) : (
        hint && <p className="mt-4 text-xs text-fg-muted">{hint}</p>
      )}
    </div>
  );
}

/** Page heading, matching PageHeader, with room for an eyebrow, facts, actions and a side slot. */
export function ExamHero({
  eyebrow,
  title,
  chips,
  actions,
  aside,
  titleInTabs = false,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  chips?: ReactNode;
  actions?: ReactNode;
  aside?: ReactNode;
  /** As in PageHeader: the tabs already name the page, so a phone does not show the title. */
  titleInTabs?: boolean;
}) {
  const titleInBar = useTitleInBar(title) || titleInTabs;
  return (
    <header className="exam-rise mb-5 sm:mb-6">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          {eyebrow && <div className="mb-2 flex flex-wrap items-center gap-2">{eyebrow}</div>}
          <h1 className={cn("text-[22px] font-semibold leading-tight tracking-tight sm:text-[26px]", titleInBar && "max-md:sr-only")}>{title}</h1>
          {chips && <div className={cn("flex flex-wrap gap-2", titleInBar ? "md:mt-2" : "mt-2")}>{chips}</div>}
          {actions && <div className="page-actions mt-3 flex flex-wrap items-center gap-2 sm:mt-4">{actions}</div>}
        </div>
        {aside && <div className="shrink-0">{aside}</div>}
      </div>
    </header>
  );
}

/** Status uses blue/indigo/green, so campuses get the other tones; keyed by id so a campus keeps its colour everywhere. */
const CAMPUS_TONES: Tone[] = ["orange", "cyan", "rose", "purple", "green"];
export const campusTone = (id: number): Tone => CAMPUS_TONES[id % CAMPUS_TONES.length];

/** Read-only fact in the hero (campus, term, date). Plain text, not a pill, so it never looks like a button. */
export function Chip({ icon, tone, children }: { icon?: IconComponent; tone?: Tone; children: ReactNode }) {
  return (
    <span
      style={tone ? toneStyle(tone) : undefined}
      className={cn("inline-flex items-center gap-1.5 text-[13px]", tone ? "font-semibold text-(--tone)" : "text-fg-muted")}
    >
      {icon && <Icon icon={icon} size={14} />}
      {children}
    </span>
  );
}

/** Circular progress with a label in the middle. */
export function ProgressRing({ value, max, label, sublabel }: { value: number; max: number; label: ReactNode; sublabel?: ReactNode }) {
  const gradientId = useId();
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  const r = 44;
  const c = 2 * Math.PI * r;
  return (  
    <div className="relative grid size-32 place-items-center" role="img" aria-label={`${Math.round(pct * 100)}% complete`}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--exam-1)" />
            <stop offset="100%" stopColor="var(--exam-2)" />
          </linearGradient>
        </defs>
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--surface-active)" strokeWidth="8" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ transition: "stroke-dashoffset 600ms var(--ease-out)" }}
        />
      </svg>
      <div className="text-center">
        <p className="text-2xl font-bold leading-none tabular-nums">{label}</p>
        {sublabel && <p className="mt-1 text-[11px] text-fg-muted">{sublabel}</p>}
      </div>
    </div>
  );
}

const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short" });
const month = new Intl.DateTimeFormat("en-GB", { month: "short" });

/** Calendar-style day picker ("Sat / 3 / Oct") used on Schedule, Attendance and Roster. */
export function DayTabs({
  days,
  value,
  onChange,
  extra,
  className,
}: {
  days: { id: number; date: string }[];
  value: number | null;
  onChange: (id: number) => void;
  /** An extra tab after the days, e.g. "All days". */
  extra?: { label: string; selected: boolean; onSelect: () => void };
  className?: string;
}) {
  return (
    <div role="tablist" aria-label="Exam day" className={cn("flex gap-2 overflow-x-auto pb-1", className)}>
      {days.map((d) => {
        const date = new Date(`${d.date}T00:00:00`);
        const on = d.id === value;
        return (
          <button
            key={d.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(d.id)}
            className={cn(
              "flex w-14 shrink-0 flex-col items-center rounded-xl py-1.5 transition-all",
              on ? "exam-active" : "border border-border bg-surface text-fg-muted hover:border-border-strong hover:text-fg",
            )}
          >
            <span className={cn("text-[10px] font-medium uppercase tracking-wide", on ? "text-white/80" : "")}>{weekday.format(date)}</span>
            <span className={cn("text-lg font-bold leading-tight tabular-nums", !on && "text-fg")}>{date.getDate()}</span>
            <span className={cn("text-[10px]", on ? "text-white/80" : "")}>{month.format(date)}</span>
          </button>
        );
      })}
      {extra && (
        <button
          type="button"
          role="tab"
          aria-selected={extra.selected}
          onClick={extra.onSelect}
          className={cn(
            "shrink-0 rounded-xl px-4 text-sm font-medium transition-all",
            extra.selected ? "exam-active" : "border border-border bg-surface text-fg-muted hover:border-border-strong hover:text-fg",
          )}
        >
          {extra.label}
        </button>
      )}
    </div>
  );
}

/** Small segmented tabs (two or three options). */
export function SegmentedTabs<T extends string>({ items, value, onChange }: { items: { id: T; label: ReactNode }[]; value: T; onChange: (id: T) => void }) {
  const strip = useActiveInView<HTMLDivElement>(value);
  return (
    // Wider than the screen: the strip slides, each name stays on one line.
    <div ref={strip} className="tab-strip inline-flex max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-surface-muted p-1 align-top">
      {items.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-pressed={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            "min-h-8 shrink-0 rounded-lg px-3 text-sm whitespace-nowrap transition-all max-md:min-h-9 max-md:grow",
            value === t.id ? "bg-surface font-semibold text-fg shadow-sm ring-1 ring-border" : "text-fg-muted hover:text-fg",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Coloured banner for notes, warnings and results. */
export function Callout({ tone, icon, title, children, className }: { tone: "info" | "success" | "warning" | "danger"; icon?: IconComponent; title?: ReactNode; children?: ReactNode; className?: string }) {
  const styles = {
    info: "border-info/30 bg-info-soft text-info-soft-fg",
    success: "border-success/30 bg-success-soft text-success-soft-fg",
    warning: "border-warning/40 bg-warning-soft text-warning-soft-fg",
    danger: "border-danger/40 bg-danger-soft text-danger-soft-fg",
  }[tone];
  return (
    <div role={tone === "danger" ? "alert" : undefined} className={cn("flex items-start gap-3 rounded-xl border p-3.5 text-sm", styles, className)}>
      {icon && <Icon icon={icon} size={18} className="mt-0.5" />}
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn(title && "mt-0.5 opacity-90")}>{children}</div>}
      </div>
    </div>
  );
}
