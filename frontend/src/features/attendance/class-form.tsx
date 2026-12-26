"use client";

import { useState, type FormEvent } from "react";
import { CalendarDays, TriangleExclamationPoint, X } from "@/components/icons";
import { Button, Combobox, ErrorState, Input, Modal, Select, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { Callout } from "@/features/exams/ui";
import { studentsApi } from "@/features/students/api";
import { ChoiceSelect, toOptions } from "@/features/students/shared";
import { attendanceApi, clashesOf, type AttendanceClass, type Clash, type ClassDetail, type ClassInput, type TermDates } from "./api";
import { termText } from "./academic-calendar";
import { ScheduleFields } from "./schedule-fields";

const n = (v: string) => (v === "" ? null : Number(v));
const DATES = ["starts_on", "ends_on", "makeup_starts_on", "makeup_ends_on"] as const;
const s = (v: number | null | undefined) => (v ? String(v) : "");

type Form = Record<"campus_id" | "academic_year_id" | "batch_id" | "shift_id" | "class_group_id" | "lecturer_id", string> & {
  year_level: string;
  semester: string;
  subject: string;
  room: string;
  major_ids: string[];
  admin_note: string;
  auto_fill: boolean;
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
    major_ids: (c?.major_ids ?? []).map(String),
    admin_note: c?.admin_note ?? "",
    auto_fill: c?.auto_fill ?? true,
    class_group_id: s(c?.class_group?.id),
    lecturer_id: s(c?.lecturer?.id),
    year_level: String(c?.year_level ?? 1),
    semester: String(c?.semester ?? 1),
    subject: c?.subject ?? "",
    room: c?.room ?? "",
    weekdays: c?.weekdays ?? [],
    start_time: c?.start_time ?? "",
    end_time: c?.end_time ?? "",
    late_after_minutes: String(c?.late_after_minutes ?? 15),
    periods_per_meeting: String(c?.periods_per_meeting ?? 2),
    starts_on: c?.starts_on ?? "",
    ends_on: c?.ends_on ?? "",
    makeup_starts_on: c?.makeup_starts_on ?? "",
    makeup_ends_on: c?.makeup_ends_on ?? "",
  };
}

/** What the Schedule page already knows of a new class: the lecturer and the day of the empty place. */
export type ClassPreset = { lecturer_id?: number; weekday?: number };

/**
 * Create or edit a class. With auto_fill the backend also fills the list with every Active student of
 * the same campus, batch, shift, year and semester (and major / group when set).
 * `mine`: a lecturer's own class. No lecturer to choose, and only the questions a lecturer can answer.
 */
export function ClassFormModal({ value, mine = false, preset, onClose, onSaved }: { value: AttendanceClass | null; mine?: boolean; preset?: ClassPreset; onClose: () => void; onSaved: (saved: ClassDetail) => void }) {
  const toast = useToast();
  // The office's lists are closed to lecturers, who get a short version with the shift times.
  const lookups = useRequest((signal) => studentsApi.lookups(signal), "lookups", { enabled: !mine });
  const settings = useRequest((signal) => attendanceApi.settings(signal), "attendance-settings", { enabled: !mine });
  const own = useRequest((signal) => attendanceApi.myClassForm(signal), "my-class-form", { enabled: mine });
  const calendar = useRequest((signal) => attendanceApi.terms(signal), "attendance-terms", { enabled: !mine });
  const L = mine ? own.data : lookups.data;
  const shiftTimes = (mine ? own.data : settings.data)?.shift_times ?? {};
  const currentYear = L?.academic_years.find((y) => y.is_current)?.id;
  const [form, setForm] = useState<Form>(() => ({
    ...initial(value, currentYear),
    ...(preset?.lecturer_id ? { lecturer_id: String(preset.lecturer_id) } : {}),
    ...(preset?.weekday ? { weekdays: [preset.weekday] } : {}),
  }));
  const [errors, setErrors] = useState<ApiError | null>(null);
  // Belongs to the form as it was sent: any change to the form asks the server again.
  const [clash, setClash] = useState<{ form: Form; list: Clash[] } | null>(null);
  const clashes = clash?.form === form ? clash.list : [];
  const set = <K extends keyof Form>(key: K, v: Form[K]) => setForm((f) => ({ ...f, [key]: v }));

  // The current academic year arrives after the first render on a new class.
  if (!value && !form.academic_year_id && currentYear) set("academic_year_id", String(currentYear));

  // Term dates come from the academic calendar. The office may type others for one class; a lecturer never types them.
  const sameTerm = !!value && value.year_level === Number(form.year_level) && value.semester === Number(form.semester);
  const [intake, setIntake] = useState("");
  // The same choice the server makes (AcademicCalendar::termFor): the batch's own dates, else those for every batch.
  const terms = (mine ? own.data?.terms : calendar.data) ?? [];
  const study = form.weekdays.some((d) => d >= 6) ? "weekend" : "weekday";
  const batchTerms = terms.filter((t) => String(t.batch_id) === form.batch_id && t.year_level === Number(form.year_level) && t.semester === Number(form.semester) && (!t.study || t.study === study));
  const everyBatch = terms
    .filter((t) => !t.batch_id && t.semester === Number(form.semester) && [0, Number(form.year_level)].includes(t.year_level) && (mine || String(t.academic_year_id) === form.academic_year_id))
    .sort((a, b) => b.year_level - a.year_level)[0]; // the dates of this year level before those of every year
  // Two intakes: never guess. An existing class shows the one whose dates it has.
  const chosen = batchTerms.length === 1 ? batchTerms[0] : (batchTerms.find((t) => String(t.intake) === intake) ?? batchTerms.find((t) => !!value && DATES.every((d) => value[d] === t[d])));
  const calendarTerm: TermDates | undefined = batchTerms.length ? chosen : everyBatch;
  const sameClass = sameTerm && String(value?.batch?.id) === form.batch_id && !intake;
  const term = mine && sameClass ? value : calendarTerm;
  const [ownDates, setOwnDates] = useState<boolean | null>(null);
  // An existing class keeps the dates it has, unless they are those of the calendar.
  const typedDates = !mine && (ownDates === true || (!calendarTerm && batchTerms.length < 2) || (ownDates === null && !!value && !!calendarTerm && !DATES.every((d) => value[d] === calendarTerm[d])));

  const save = useAsyncAction(
    (input: ClassInput) => {
      if (mine) return value ? attendanceApi.updateMyClass(value.id, input) : attendanceApi.createMyClass(input);
      return value ? attendanceApi.updateClass(value.id, input) : attendanceApi.createClass(input);
    },
    {
      onSuccess: (saved) => {
        toast.success(value ? "Class saved" : `Class created with ${saved.students.length} students`, { description: saved.subject });
        onSaved(saved);
      },
      onError: (e) => {
        const list = clashesOf(e);
        if (list.length) setClash({ form, list });
        else setErrors(e instanceof ApiError ? e : null);
      },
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
      major_ids: form.major_ids.map(Number),
      admin_note: form.admin_note.trim() || null,
      auto_fill: form.auto_fill,
      allow_clash: clashes.length > 0,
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
      ...(mine && intake ? { calendar_intake: Number(intake) } : {}),
      periods_per_meeting: Number(form.periods_per_meeting || 2),
      ...(term && !typedDates
        ? { starts_on: term.starts_on, ends_on: term.ends_on, makeup_starts_on: term.makeup_starts_on, makeup_ends_on: term.makeup_ends_on }
        : { starts_on: form.starts_on, ends_on: form.ends_on, makeup_starts_on: form.makeup_starts_on || null, makeup_ends_on: form.makeup_ends_on || null }),
    });
  };

  /** The usual time of the shift is suggested; a time already chosen by hand is kept. */
  const pickShift = (v: string) => {
    const code = L?.shifts.find((x) => String(x.id) === v)?.code ?? "";
    setForm((f) => {
      const suggested = !f.start_time || Object.values(shiftTimes).some(([a, b]) => a === f.start_time && b === f.end_time);
      const [start_time, end_time] = (suggested && shiftTimes[code]) || [f.start_time, f.end_time];
      return { ...f, shift_id: v, start_time, end_time };
    });
  };

  const err = (field: string) => errors?.fieldError(field);
  const range = (count: number | undefined) => Array.from({ length: count ?? 0 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));
  const majors = (L?.majors ?? []);
  const groups = (L?.class_groups ?? []).filter((g) => (!form.major_ids.length || !g.major_id || form.major_ids.includes(String(g.major_id))) && (!g.year_level || String(g.year_level) === form.year_level));
  const lecturers = (settings.data?.lecturers ?? []).map((l) => ({ value: String(l.id), label: `${l.name}${l.code ? ` (${l.code})` : ""}` }));

  const students = (
    <Section title={mine ? "Which students" : "Who is in the class"}>
      <ChoiceSelect required label="Campus" value={form.campus_id} onChange={(v) => set("campus_id", v)} options={toOptions(L?.campuses)} error={err("campus_id")} />
      <ChoiceSelect required label="Batch" value={form.batch_id} onChange={(v) => set("batch_id", v)} options={(L?.batches ?? []).map((b) => ({ value: String(b.id), label: b.code || b.name_en }))} error={err("batch_id")} />
      <ChoiceSelect required label="Shift" value={form.shift_id} onChange={pickShift} options={toOptions(L?.shifts)} error={err("shift_id")} />
      <Select label="Year" value={form.year_level} onValueChange={(v) => set("year_level", v)} options={range(L?.max_year_level)} error={err("year_level")} />
      <Select label="Semester" value={form.semester} onValueChange={(v) => set("semester", v)} options={range(L?.semesters_per_year)} error={err("semester")} />
      {!mine && <ChoiceSelect label="Academic year" value={form.academic_year_id} onChange={(v) => set("academic_year_id", v)} options={toOptions(L?.academic_years)} error={err("academic_year_id")} />}
      <div className="sm:col-span-2">
        <Combobox
          label="Majors"
          hint="Leave empty for every major."
          placeholder={form.major_ids.length ? "Add another major" : "Every major"}
          value=""
          onValueChange={(v) => v && setForm((f) => ({ ...f, major_ids: [...f.major_ids, v], class_group_id: "" }))}
          options={majors.filter((m) => !form.major_ids.includes(String(m.id))).map((m) => ({ value: String(m.id), label: majorLabel(m) }))}
          error={err("major_ids")}
        />
        {form.major_ids.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {form.major_ids.map((id) => {
              const major = majors.find((m) => String(m.id) === id);
              const label = major ? majorLabel(major) : `#${id}`;
              return (
                <li key={id}>
                  <button
                    type="button"
                    aria-label={`Remove ${label}`}
                    onClick={() => setForm((f) => ({ ...f, major_ids: f.major_ids.filter((x) => x !== id), class_group_id: "" }))}
                    className="inline-flex min-h-7 items-center gap-1 rounded-full bg-primary-soft px-2.5 text-xs font-medium text-primary-soft-fg hover:opacity-80"
                  >
                    {label}
                    <X className="size-3" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <ChoiceSelect
        label="Class group"
        emptyLabel="— Every group —"
        value={form.class_group_id}
        onChange={(v) => set("class_group_id", v)}
        options={groups.map((g) => ({ value: String(g.id), label: g.code || g.name_en }))}
        error={err("class_group_id")}
      />
    </Section>
  );
  const subject = (
    <Section title={mine ? "Subject and room" : "Subject, lecturer and room"}>
      <Input id="att-subject" required label="Subject" value={form.subject} onChange={(e) => set("subject", e.target.value)} error={err("subject")} containerClassName="sm:col-span-2" />
      {!mine && <Combobox label="Lecturer" placeholder="Type a name or ID" value={form.lecturer_id} onValueChange={(v) => set("lecturer_id", v)} options={lecturers} error={err("lecturer_id")} />}
      <Input id="att-room" label="Room" value={form.room} onChange={(e) => set("room", e.target.value)} error={err("room")} />
      {!mine && (
        <Input
          id="att-note"
          label="Note for the lecturer"
          hint={<span className="max-sm:hidden">Shown at the top of the class page.</span>}
          maxLength={2000}
          value={form.admin_note}
          onChange={(e) => set("admin_note", e.target.value)}
          error={err("admin_note")}
          containerClassName="sm:col-span-2"
        />
      )}
    </Section>
  );

  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      dismissible={!save.pending}
      title={value ? "Edit class" : "New class"}
      description={value?.subject}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button type="submit" form="attendance-class-form" loading={save.pending} disabled={(mine && !term) || (!mine && batchTerms.length > 1 && !chosen && !typedDates)}>
            {clashes.length ? (value ? "Save anyway" : "Create anyway") : value ? "Save" : "Create class"}
          </Button>
        </>
      }
    >
      <form id="attendance-class-form" onSubmit={submit} className="space-y-6">
        {mine && !!own.error && !own.data && <ErrorState compact title="Could not load the lists" error={own.error} onRetry={own.refetch} />}
        {errors && !Object.keys(errors.errors).length && (
          <Callout tone="danger" title="Could not save">
            {getErrorMessage(errors)}
          </Callout>
        )}

        {!mine && (
          <fieldset>
            <legend className="mb-3 text-xs font-semibold uppercase tracking-wide text-fg-muted">Student list</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              <ListChoice on={form.auto_fill} title="Fill automatically" text="Every Active student of the campus, batch, shift, year and semester below. You can still add others." onPick={() => set("auto_fill", true)} />
              <ListChoice on={!form.auto_fill} title="I choose the students" text="Starts empty. Pick the students from the student list after saving." onPick={() => set("auto_fill", false)} />
            </div>
          </fieldset>
        )}

        {mine ? (
          <>
            {subject}
            {students}
          </>
        ) : (
          <>
            {students}
            {subject}
          </>
        )}

        <Section title="When">
          <ScheduleFields value={form} onChange={(next) => setForm((f) => ({ ...f, ...next }))} error={err} />
          <span className="hidden sm:block" />
          <Input
            id="att-late"
            type="number"
            min={0}
            max={240}
            label="Late after (minutes)"
            hint={<span className="max-sm:hidden">Counted from when the QR code of that session is first shown.</span>}
            value={form.late_after_minutes}
            onChange={(e) => set("late_after_minutes", e.target.value)}
            error={err("late_after_minutes")}
          />
          <Select
            label="Sessions per class day"
            hint={<span className="max-sm:hidden">2 = first half and second half, each with its own scan.</span>}
            value={form.periods_per_meeting}
            onValueChange={(v) => set("periods_per_meeting", v)}
            options={range(4)}
            error={err("periods_per_meeting")}
          />
        </Section>

        {batchTerms.length > 1 && (
          <Select
            label="Intake of this batch"
            value={chosen ? String(chosen.intake) : ""}
            onValueChange={setIntake}
            options={batchTerms.map((t) => ({ value: String(t.intake), label: `Intake ${t.intake}: ${termText(t)}` }))}
            error={err("calendar_intake")}
          />
        )}

        {mine || !typedDates ? (
          <section aria-label="Term dates">
            {term ? (
              <Callout tone="info" icon={CalendarDays} title={`Term: ${termText(term)}`}>
                Set by the Registrar&apos;s Office in the academic calendar.
                {!mine && (
                  <button type="button" className="ml-1 font-semibold underline underline-offset-2" onClick={() => setOwnDates(true)}>
                    Use other dates
                  </button>
                )}
              </Callout>
            ) : (
              !!L && (
                <Callout tone="warning" icon={TriangleExclamationPoint} title={`No dates yet for Year ${form.year_level}, Semester ${form.semester}`}>
                  The Registrar&apos;s Office sets them in the academic calendar. Check the year and semester, or contact the office.
                </Callout>
              )
            )}
          </section>
        ) : (
          <Section title="Term">
            <Input id="att-starts" type="date" required label="Term starts" value={form.starts_on} onChange={(e) => set("starts_on", e.target.value)} error={err("starts_on")} />
            <Input id="att-ends" type="date" required label="Term ends" value={form.ends_on} onChange={(e) => set("ends_on", e.target.value)} error={err("ends_on")} />
            <span className="text-xs">
              {calendarTerm && (
                <button type="button" className="mt-7 text-left font-semibold text-primary underline underline-offset-2" onClick={() => setOwnDates(false)}>
                  Use the academic calendar
                </button>
              )}
            </span>
            <Input id="att-mu-start" type="date" label="Make-up class from" value={form.makeup_starts_on} onChange={(e) => set("makeup_starts_on", e.target.value)} error={err("makeup_starts_on")} />
            <Input id="att-mu-end" type="date" label="Make-up class to" value={form.makeup_ends_on} onChange={(e) => set("makeup_ends_on", e.target.value)} error={err("makeup_ends_on")} />
          </Section>
        )}
        {/* Last, next to the button that saves anyway. */}
        {clashes.length > 0 && <ClashCallout clashes={clashes} />}
      </form>
    </Modal>
  );
}

/** Shown before saving anyway: who or what is busy at that time. */
export function ClashCallout({ clashes }: { clashes: Clash[] }) {
  return (
    <div role="alert" ref={scrollHere}>
      <Callout tone="warning" icon={TriangleExclamationPoint} title={clashes.some((c) => c.type !== "same") ? "Busy at this time" : "This class may already exist"}>
        <ul className="space-y-0.5">
          {clashes.map((c) => (
            <li key={`${c.type}-${c.class_id}`}>{c.message}</li>
          ))}
        </ul>
        <p className="mt-1">Change the time or room, or save anyway if you are sure.</p>
      </Callout>
    </div>
  );
}

/** On a phone the form is long: bring the warning into view when it appears. */
const scrollHere = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

function ListChoice({ on, title, text, onPick }: { on: boolean; title: string; text: string; onPick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPick}
      className={cn("rounded-xl border p-3 text-left transition-colors", on ? "border-primary bg-primary-soft ring-1 ring-primary" : "border-border hover:bg-surface-muted")}
    >
      <span className="block text-sm font-semibold">{title}</span>
      <span className="mt-0.5 block text-xs text-fg-muted max-sm:hidden">{text}</span>
    </button>
  );
}

const majorLabel = (m: { code: string | null; name_en: string }) => (m.code ? `${m.code} · ${m.name_en}` : m.name_en);

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-3 text-xs font-semibold uppercase tracking-wide text-fg-muted">{title}</legend>
      <div className="grid gap-4 sm:grid-cols-3">{children}</div>
    </fieldset>
  );
}
