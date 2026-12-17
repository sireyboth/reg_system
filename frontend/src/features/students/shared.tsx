"use client";

import type { ComponentProps, ReactNode } from "react";
import { Badge, Field, Select, type BadgeTone, type SelectOption } from "@/components/ui";
import { inputClasses } from "@/components/shadcn/input";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { studentsApi, type FixedOption, type Lookup, type Lookups, type OptionType } from "./api";

/** Every dropdown value for the student screens, loaded once per screen. */
export function useLookups() {
  return useRequest((signal) => studentsApi.lookups(signal), "lookups");
}

/** "Computer Science" or "Computer Science · វិទ្យាសាស្ត្រកុំព្យូទ័រ". */
export function lookupLabel(item: Pick<Lookup, "name_en" | "name_kh"> | null | undefined, withKhmer = false): string {
  if (!item) return "";
  return withKhmer && item.name_kh ? `${item.name_en} · ${item.name_kh}` : item.name_en;
}

export function toOptions(items: Lookup[] | undefined, withKhmer = false): SelectOption[] {
  return (items ?? []).map((item) => ({ value: String(item.id), label: lookupLabel(item, withKhmer) || item.code || `#${item.id}` }));
}

export function codeOptions(lookups: Lookups | undefined, type: OptionType): SelectOption[] {
  return (lookups?.options[type] ?? []).map((o) => ({ value: o.code, label: o.name_kh ? `${o.name_en} · ${o.name_kh}` : o.name_en }));
}

export function fixedOptions(items: FixedOption[] | undefined): SelectOption[] {
  return (items ?? []).map((o) => ({ value: o.value, label: `${o.en} · ${o.kh}` }));
}

export function optionName(lookups: Lookups | undefined, type: OptionType, code: string | null | undefined): string {
  if (!code) return "";
  return lookups?.options[type]?.find((o) => o.code === code)?.name_en ?? code;
}

export function fixedName(items: FixedOption[] | undefined, value: string | null | undefined): string {
  if (!value) return "";
  return items?.find((o) => o.value === value)?.en ?? value;
}

const TONES: Record<string, BadgeTone> = {
  // Status (student)
  new: "primary",
  old: "neutral",
  // Semester status
  active: "success",
  retake_subject: "warning",
  add_subject: "info",
  re_enrolled: "info",
  campus_move_in: "info",
  campus_move_out: "neutral",
  unpaid: "danger",
  dropout: "danger",
  graduated: "primary",
  other: "neutral",
};

export function StatusBadge({ code, label }: { code: string | null | undefined; label: string }) {
  if (!code) return <span className="text-xs text-fg-subtle">—</span>;
  return (
    <Badge tone={TONES[code] ?? "neutral"} dot>
      {/* Lookup names can be stored lowercase ("active"); show them as a label. */}
      {label ? label.charAt(0).toUpperCase() + label.slice(1) : label}
    </Badge>
  );
}

export const NONE = "__none__";

/**
 * Select that can be emptied. Radix Select has no empty value, so "" is mapped to a "None" (or
 * "All", for filters) item.
 */
export function ChoiceSelect({
  value,
  onChange,
  options,
  emptyLabel = "— None —",
  required,
  ...props
}: Omit<ComponentProps<typeof Select>, "value" | "onValueChange" | "options"> & {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  emptyLabel?: string;
}) {
  const all = required ? options : [{ value: NONE, label: emptyLabel }, ...options];
  return (
    <Select
      {...props}
      required={required}
      options={all}
      value={value === "" ? (required ? "" : NONE) : value}
      onValueChange={(v) => onChange(v === NONE ? "" : v)}
    />
  );
}

export function Textarea({
  id,
  label,
  hint,
  error,
  className,
  ...props
}: ComponentProps<"textarea"> & { id: string; label?: ReactNode; hint?: ReactNode; error?: ReactNode }) {
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <textarea
        id={id}
        aria-invalid={error ? true : undefined}
        className={cn(inputClasses, "h-auto min-h-20 py-2 leading-relaxed", className)}
        {...props}
      />
    </Field>
  );
}

/** Label / value pair for detail views. */
export function DetailItem({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  const empty = children === null || children === undefined || children === "";
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-xs font-medium text-fg-muted">{label}</dt>
      <dd className={cn("mt-0.5 break-words text-sm", empty && "text-fg-subtle")}>{empty ? "—" : children}</dd>
    </div>
  );
}

export const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" });
export const dateTimeFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function formatDate(value: string | null | undefined, withTime = false): string {
  if (!value) return "";
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  return Number.isNaN(date.getTime()) ? value : (withTime ? dateTimeFormat : dateFormat).format(date);
}
