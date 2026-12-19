"use client";

import { useState, type FormEvent } from "react";
import { Button, Input, Modal, Select, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { Callout } from "@/features/exams/ui";
import { ChoiceSelect, toOptions, useLookups } from "@/features/students/shared";
import { WEEKDAYS, attendanceApi, type AttendanceClass, type ClassDetail, type ClassInput } from "./api";

const n = (v: string) => (v === "" ? null : Number(v));
const s = (v: number | null | undefined) => (v ? String(v) : "");

type Form = Record<"campus_id" | "academic_year_id" | "batch_id" | "shift_id" | "major_id" | "class_group_id" | "lecturer_id", string> & {
  year_level: string;
  semester: string;
  subject: string;
  room: string;
  weekdays: number[];
  start_time: string;
  end_time: string;
  late_after_minutes: string;
  periods_per_meeting: string;
  starts_on: string;
  ends_on: string;
  makeup_starts_on: string;
  makeup_ends_on: string;
};

function initial(c: AttendanceClass | null, currentYearId: number | undefined): Form {
  return {
    campus_id: s(c?.campus?.id),
    academic_year_id: s(c?.academic_year_id ?? currentYearId),
    batch_id: s(c?.batch?.id),
    shift_id: s(c?.shift?.id),
    major_id: s(c?.major?.id),
    class_group_id: s(c?.class_group?.id),
    lecturer_id: s(c?.lecturer?.id),
    year_level: String(c?.year_level ?? 1),
    semester: String(c?.semester ?? 1),
    subject: c?.subject ?? "",
    room: c?.room ?? "",
    weekdays: c?.weekdays ?? [],
    start_time: c?.start_time ?? "",
    end_time: c?.end_time ?? "",
    late_after_minutes: String(c?.late_after_minutes ?? 20),
    periods_per_meeting: String(c?.periods_per_meeting ?? 1),
    starts_on: c?.starts_on ?? "",
    ends_on: c?.ends_on ?? "",
    makeup_starts_on: c?.makeup_starts_on ?? "",
    makeup_ends_on: c?.makeup_ends_on ?? "",
  };
}

/**
 * Create or edit a class. On create the backend also fills the list with every Active student of
 * the same campus, batch, shift, year and semester (and major / group when set).
 */
export function ClassFormModal({ value, onClose, onSaved }: { value: AttendanceClass | null; onClose: () => void; onSaved: (saved: ClassDetail) => void }) {
  const toast = useToast();
  const lookups = useLookups();
  const settings = useRequest((signal) => attendanceApi.settings(signal), "attendance-settings");
  const currentYear = lookups.data?.academic_years.find((y) => y.is_current)?.id;
  const [form, setForm] = useState<Form>(() => initial(value, currentYear));
  const [errors, setErrors] = useState<ApiError | null>(null);
  const set = <K extends keyof Form>(key: K, v: Form[K]) => setForm((f) => ({ ...f, [key]: v }));

  // The current academic year arrives after the first render on a new class.
  if (!value && !form.academic_year_id && currentYear) set("academic_year_id", String(currentYear));

  const save = useAsyncAction(
    (input: ClassInput) => (value ? attendanceApi.updateClass(value.id, input) : attendanceApi.createClass(input)),
    {
      onSuccess: (saved) => {
        toast.success(value ? "Class saved" : `Class created with ${saved.students.length} students`, { description: saved.subject });
        onSaved(saved);
      },
      onError: (e) => setErrors(e instanceof ApiError ? e : null),
    },
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setErrors(null);
    save.run({
      campus_id: n(form.campus_id),
      academic_year_id: n(form.academic_year_id),
      batch_id: n(form.batch_id),
      shift_id: n(form.shift_id),
      major_id: n(form.major_id),
      class_group_id: n(form.class_group_id),
      lecturer_id: n(form.lecturer_id),
      year_level: Number(form.year_level),
      semester: Number(form.semester),
      subject: form.subject.trim(),
      room: form.room.trim(),
      weekdays: form.weekdays,
      start_time: form.start_time,
      end_time: form.end_time,
      late_after_minutes: Number(form.late_after_minutes || 0),
      periods_per_meeting: Number(form.periods_per_meeting || 1),
      starts_on: form.starts_on,
      ends_on: form.ends_on,
      makeup_starts_on: form.makeup_starts_on || null,
      makeup_ends_on: form.makeup_ends_on || null,
    });
  };

  const err = (field: string) => errors?.fieldError(field);
  const L = lookups.data;
  const range = (count: number | undefined) => Array.from({ length: count ?? 0 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));
  const majors = (L?.majors ?? []);
  const groups = (L?.class_groups ?? []).filter((g) => (!form.major_id || !g.major_id || String(g.major_id) === form.major_id) && (!g.year_level || String(g.year_level) === form.year_level));
  const lecturers = (settings.data?.lecturers ?? []).map((l) => ({ value: String(l.id), label: `${l.name}${l.code ? ` (${l.code})` : ""}` }));

  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      dismissible={!save.pending}
      title={value ? "Edit class" : "New class"}
      description={value ? value.subject : "The class list is filled from the main student list: Active students of this campus, batch, shift, year and semester."}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button type="submit" form="attendance-class-form" loading={save.pending}>
            {value ? "Save" : "Create class"}
          </Button>
        </>
      }
    >
      <form id="attendance-class-form" onSubmit={submit} className="space-y-6">
        {errors && !Object.keys(errors.errors).length && (
          <Callout tone="danger" title="Could not save">
            {getErrorMessage(errors)}
          </Callout>
        )}

        <Section title="Who is in the class">
          <ChoiceSelect required label="Campus" value={form.campus_id} onChange={(v) => set("campus_id", v)} options={toOptions(L?.campuses)} error={err("campus_id")} />
          <ChoiceSelect required label="Batch" value={form.batch_id} onChange={(v) => set("batch_id", v)} options={(L?.batches ?? []).map((b) => ({ value: String(b.id), label: b.code || b.name_en }))} error={err("batch_id")} />
          <ChoiceSelect required label="Shift" value={form.shift_id} onChange={(v) => set("shift_id", v)} options={toOptions(L?.shifts)} error={err("shift_id")} />
          <Select label="Year" value={form.year_level} onValueChange={(v) => set("year_level", v)} options={range(L?.max_year_level)} error={err("year_level")} />
          <Select label="Semester" value={form.semester} onValueChange={(v) => set("semester", v)} options={range(L?.semesters_per_year)} error={err("semester")} />
          <ChoiceSelect label="Academic year" value={form.academic_year_id} onChange={(v) => set("academic_year_id", v)} options={toOptions(L?.academic_years)} error={err("academic_year_id")} />
          <ChoiceSelect
            label="Major"
            hint="Leave empty for every major (shared subject)."
            emptyLabel="— Every major —"
            value={form.major_id}
            onChange={(v) => setForm((f) => ({ ...f, major_id: v, class_group_id: "" }))}
            options={majors.map((m) => ({ value: String(m.id), label: m.code ? `${m.code} · ${m.name_en}` : m.name_en }))}
            error={err("major_id")}
          />
          <ChoiceSelect
            label="Class group"
            emptyLabel="— Every group —"
            value={form.class_group_id}
            onChange={(v) => set("class_group_id", v)}
            options={groups.map((g) => ({ value: String(g.id), label: g.code || g.name_en }))}
            error={err("class_group_id")}
          />
        </Section>

        <Section title="Subject, lecturer and room">
          <Input id="att-subject" required label="Subject" value={form.subject} onChange={(e) => set("subject", e.target.value)} error={err("subject")} containerClassName="sm:col-span-2" />
          <ChoiceSelect label="Lecturer" value={form.lecturer_id} onChange={(v) => set("lecturer_id", v)} options={lecturers} error={err("lecturer_id")} />
          <Input id="att-room" label="Room" value={form.room} onChange={(e) => set("room", e.target.value)} error={err("room")} />
        </Section>

        <Section title="When">
          <div className="sm:col-span-3">
            <p className="mb-1.5 text-sm font-medium">Class days</p>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((d) => {
                const on = form.weekdays.includes(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set("weekdays", on ? form.weekdays.filter((x) => x !== d.id) : [...form.weekdays, d.id])}
                    className={cn(
                      "min-h-9 min-w-14 rounded-lg border px-3 text-sm transition-colors",
                      on ? "border-primary bg-primary text-primary-fg" : "border-border text-fg-muted hover:bg-surface-muted",
                      d.id >= 6 && !on && "border-dashed",
                    )}
                  >
                    {d.short}
                  </button>
                );
              })}
            </div>
            {err("weekdays") && <p className="mt-1 text-xs text-danger">{err("weekdays")}</p>}
          </div>
          <Input id="att-start" type="time" required label="Starts at" value={form.start_time} onChange={(e) => set("start_time", e.target.value)} error={err("start_time")} />
          <Input id="att-end" type="time" required label="Ends at" value={form.end_time} onChange={(e) => set("end_time", e.target.value)} error={err("end_time")} />
          <Input
            id="att-late"
            type="number"
            min={0}
            max={240}
            label="Late after (minutes)"
            hint="A scan later than this is marked L."
            value={form.late_after_minutes}
            onChange={(e) => set("late_after_minutes", e.target.value)}
            error={err("late_after_minutes")}
          />
          <Select
            label="Periods per meeting"
            hint="Weekend classes are usually 2: one scan marks both."
            value={form.periods_per_meeting}
            onValueChange={(v) => set("periods_per_meeting", v)}
            options={range(4)}
            error={err("periods_per_meeting")}
          />
        </Section>

        <Section title="Term">
          <Input id="att-starts" type="date" required label="Term starts" value={form.starts_on} onChange={(e) => set("starts_on", e.target.value)} error={err("starts_on")} />
          <Input id="att-ends" type="date" required label="Term ends" value={form.ends_on} onChange={(e) => set("ends_on", e.target.value)} error={err("ends_on")} />
          <span className="hidden sm:block" />
          <Input id="att-mu-start" type="date" label="Make-up class from" value={form.makeup_starts_on} onChange={(e) => set("makeup_starts_on", e.target.value)} error={err("makeup_starts_on")} />
          <Input id="att-mu-end" type="date" label="Make-up class to" value={form.makeup_ends_on} onChange={(e) => set("makeup_ends_on", e.target.value)} error={err("makeup_ends_on")} />
        </Section>
      </form>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-3 text-xs font-semibold uppercase tracking-wide text-fg-muted">{title}</legend>
      <div className="grid gap-4 sm:grid-cols-3">{children}</div>
    </fieldset>
  );
}
