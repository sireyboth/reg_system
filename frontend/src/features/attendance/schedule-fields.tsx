"use client";

import { useState, type FormEvent } from "react";
import { Button, Input, Modal, Select, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { WEEKDAYS, attendanceApi, type ClassDetail, type ScheduleInput } from "./api";
import { clock } from "./ui";

/** 6:00 AM to 9:30 PM, every 30 minutes. A time already saved outside these steps stays selectable. */
const HALF_HOURS = Array.from({ length: 32 }, (_, i) => `${String(6 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
const timeOptions = (value: string, after = "") =>
  [...new Set([...HALF_HOURS, ...(value ? [value] : [])])]
    .sort()
    .filter((t) => t > after)
    .map((t) => ({ value: t, label: clock(t) }));

type Schedule = Omit<ScheduleInput, "room">;

/** Days and time are picked, never typed. Used by the class form (office) and the lecturer's own schedule. */
export function ScheduleFields({ value, onChange, error }: { value: Schedule; onChange: (next: Partial<Schedule>) => void; error: (field: string) => string | undefined }) {
  return (
    <>
      <div className="sm:col-span-3">
        <p className="mb-1.5 text-sm font-medium">Class days</p>
        <div className="grid grid-cols-4 gap-1.5 sm:flex sm:flex-wrap">
          {WEEKDAYS.map((d) => {
            const on = value.weekdays.includes(d.id);
            return (
              <button
                key={d.id}
                type="button"
                aria-pressed={on}
                onClick={() => onChange({ weekdays: on ? value.weekdays.filter((x) => x !== d.id) : [...value.weekdays, d.id] })}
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

/** What a lecturer may change on their own class. */
export function ScheduleModal({ value, onClose, onSaved }: { value: ClassDetail; onClose: () => void; onSaved: (d: ClassDetail) => void }) {
  const toast = useToast();
  const [form, setForm] = useState<ScheduleInput>({ weekdays: value.weekdays, start_time: value.start_time, end_time: value.end_time, room: value.room ?? "" });
  const save = useAsyncAction(() => attendanceApi.schedule(value.id, { ...form, room: form.room.trim() }), {
    onSuccess: (d) => {
      toast.success("Days and time saved");
      onSaved(d);
    },
  });
  const error = (field: string) => (save.error instanceof ApiError ? save.error.fieldError(field) : undefined);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.run();
  };
  return (
    <Modal
      open
      title="Days, time and room"
      description={value.subject}
      onClose={onClose}
      dismissible={!save.pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button type="submit" form="schedule-form" loading={save.pending} disabled={!form.weekdays.length || !form.start_time || !form.end_time}>
            Save
          </Button>
        </>
      }
    >
      <form id="schedule-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-3">
        {!!save.error && !(save.error instanceof ApiError && save.error.isValidation) && <p role="alert" className="text-sm text-danger sm:col-span-3">{getErrorMessage(save.error)}</p>}
        <ScheduleFields value={form} onChange={(next) => setForm((f) => ({ ...f, ...next }))} error={error} />
        <Input id="schedule-room" label="Room" maxLength={50} value={form.room} onChange={(e) => setForm((f) => ({ ...f, room: e.target.value }))} error={error("room")} />
      </form>
    </Modal>
  );
}
