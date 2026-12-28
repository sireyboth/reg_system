"use client";

import { Select } from "@/components/ui";
import { cn } from "@/lib/cn";
import { WEEKDAYS, type ScheduleInput } from "./api";
import { clock } from "./ui";

/** 6:00 AM to 9:30 PM, every 30 minutes. A time already saved outside these steps stays selectable. */
const HALF_HOURS = Array.from({ length: 32 }, (_, i) => `${String(6 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
const timeOptions = (value: string, after = "") =>
  [...new Set([...HALF_HOURS, ...(value ? [value] : [])])]
    .sort()
    .filter((t) => t > after)
    .map((t) => ({ value: t, label: clock(t) }));

type Schedule = Omit<ScheduleInput, "room">;

/** Days and time are picked, never typed. Used by the class form. */
export function ScheduleFields({ value, onChange, error }: { value: Schedule; onChange: (next: Partial<Schedule>) => void; error: (field: string) => string | undefined }) {
  return (
    <>
      <div className="sm:col-span-3">
        <p className="mb-1.5 text-sm font-medium">Class day <span className="font-normal text-fg-muted">(one a week)</span></p>
        <div className="grid grid-cols-4 gap-1.5 sm:flex sm:flex-wrap">
          {WEEKDAYS.map((d) => {
            const on = value.weekdays.includes(d.id);
            return (
              <button
                key={d.id}
                type="button"
                aria-pressed={on}
                onClick={() => onChange({ weekdays: on ? [] : [d.id] })}
                className={cn(
                  "min-h-10 rounded-lg border px-3 text-sm uppercase transition-colors sm:min-w-14",
                  on ? "border-primary bg-primary font-semibold text-primary-fg" : "border-border text-fg-muted hover:bg-surface-muted",
                  d.id >= 6 && !on && "border-dashed",
                )}
              >
                {d.short}
              </button>
            );
          })}
        </div>
        {error("weekdays") && <p className="mt-1 text-xs text-danger">{error("weekdays")}</p>}
      </div>
      <Select
        required
        label="Starts at"
        placeholder="Choose"
        value={value.start_time}
        onValueChange={(v) => onChange({ start_time: v, ...(value.end_time && value.end_time <= v ? { end_time: "" } : {}) })}
        options={timeOptions(value.start_time)}
        error={error("start_time")}
      />
      <Select required label="Ends at" placeholder="Choose" value={value.end_time} onValueChange={(v) => onChange({ end_time: v })} options={timeOptions(value.end_time, value.start_time)} error={error("end_time")} />
    </>
  );
}
