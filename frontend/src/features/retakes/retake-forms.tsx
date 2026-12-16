"use client";

import { useId, useState, type FormEvent } from "react";
import { BookPlus, Check, Icon, Plus, RotateCcw, X } from "@/components/icons";
import { Button, Input, Modal, Select, Tabs, useToast } from "@/components/ui";
import { inputClasses } from "@/components/shadcn/input";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useLookups } from "@/features/students/shared";
import { SheetImportModal } from "@/features/students/sheet-import-modal";
import { StudentPicker, type StudentBrief } from "@/features/students/student-picker";
import { RETAKE_TYPES, RETAKE_YEARS, retakesApi, type RetakeLine, type RetakeType } from "./api";

const NONE = "none";

/** Names offered while typing a subject: Exam Setup subjects + subjects typed before. Free text is still allowed. */
function useSubjectSuggestions() {
  return useRequest((signal) => retakesApi.subjects(signal), "retake-subjects");
}

function SubjectSuggestions({ id, names }: { id: string; names: string[] | undefined }) {
  return (
    <datalist id={id}>
      {names?.map((name) => (
        <option key={name} value={name} />
      ))}
    </datalist>
  );
}

function useBatchOptions() {
  const lookups = useLookups();
  return [
    { value: NONE, label: "Not set" },
    ...(lookups.data?.batches ?? []).map((b) => ({ value: String(b.id), label: b.code || b.name_en })),
  ];
}

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const cleanSubject = (s: string) => s.replace(/\s+/g, " ").trim();

// ---- Add subjects: one student, two tabs (Retake / Add), Year 1–5 each with Semester 1 / 2 / both --------

type YearDraft = { semesters: number[]; subjects: string[]; typing: string };
type TypeDraft = { batchId: string; note: string; years: Record<number, YearDraft> };

const emptyType = (): TypeDraft => ({
  batchId: NONE,
  note: "",
  years: Object.fromEntries(RETAKE_YEARS.map((y) => [y, { semesters: [], subjects: [], typing: "" }])),
});

/** Subjects of a year, including what is still in the box but not yet added with Enter / "Add". */
const yearSubjects = (y: YearDraft) => {
  const typed = cleanSubject(y.typing);
  return typed && !y.subjects.some((s) => sameText(s, typed)) ? [...y.subjects, typed] : y.subjects;
};

const countSubjects = (draft: TypeDraft) => RETAKE_YEARS.reduce((n, y) => n + yearSubjects(draft.years[y]).length, 0);

export function RetakeEntryModal({
  student: initialStudent,
  onClose,
  onSaved,
}: {
  /** Preset when opened from a student's panel; null lets the user pick one. */
  student: StudentBrief | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const listId = useId();
  const suggestions = useSubjectSuggestions();
  const batchOptions = useBatchOptions();
  const [student, setStudent] = useState<StudentBrief | null>(initialStudent);
  const [tab, setTab] = useState<RetakeType>("retake");
  const [drafts, setDrafts] = useState<Record<RetakeType, TypeDraft>>({ retake: emptyType(), add: emptyType() });
  const [errors, setErrors] = useState<{ student?: string; form?: string; years?: Record<string, string> }>({});
  const [failures, setFailures] = useState<string[]>([]);

  const draft = drafts[tab];
  const setYear = (type: RetakeType, year: number, change: (y: YearDraft) => YearDraft) =>
    setDrafts((d) => ({ ...d, [type]: { ...d[type], years: { ...d[type].years, [year]: change(d[type].years[year]) } } }));
  const setTypeField = (patch: Partial<TypeDraft>) => setDrafts((d) => ({ ...d, [tab]: { ...d[tab], ...patch } }));

  const addTyped = (year: number) =>
    setYear(tab, year, (y) => ({ ...y, subjects: yearSubjects(y), typing: "" }));

  const { run, pending } = useAsyncAction(async (studentId: number) => {
    // One request per subject (it saves Semester 1, 2 or both at once). Saved subjects are taken
    // off the form, so after a partial failure only the ones still to fix remain.
    const failed: string[] = [];
    let saved = 0;
    for (const type of RETAKE_TYPES.map((t) => t.id)) {
      const d = drafts[type];
      for (const year of RETAKE_YEARS) {
        const y = d.years[year];
        for (const subject of yearSubjects(y)) {
          try {
            await retakesApi.create(studentId, {
              type,
              year_level: year,
              semesters: [...y.semesters].sort(),
              subject,
              with_batch_id: d.batchId === NONE ? null : Number(d.batchId),
              note: d.note.trim() || null,
            });
            saved++;
            setYear(type, year, (cur) => ({ ...cur, typing: "", subjects: yearSubjects(cur).filter((s) => !sameText(s, subject)) }));
          } catch (err) {
            const message = err instanceof ApiError && err.isValidation ? (err.fieldError("subject") ?? getErrorMessage(err)) : getErrorMessage(err);
            failed.push(`${RETAKE_TYPES.find((t) => t.id === type)?.en}, Year ${year}: ${message}`);
          }
        }
      }
    }
    return { saved, failed };
  }, {
    onSuccess: ({ saved, failed }) => {
      setFailures(failed);
      if (saved) toast.success(`${saved} subject${saved === 1 ? "" : "s"} saved`, { description: student?.name_en });
      if (!failed.length) onSaved();
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next: typeof errors = { years: {} };
    if (!student) next.student = "Pick a student first.";
    let total = 0;
    for (const t of RETAKE_TYPES) {
      for (const year of RETAKE_YEARS) {
        const y = drafts[t.id].years[year];
        const n = yearSubjects(y).length;
        total += n;
        if (n && !y.semesters.length) next.years![`${t.id}-${year}`] = "Choose Semester 1, Semester 2 or both.";
        if (!n && y.semesters.length) next.years![`${t.id}-${year}`] = "Add at least one subject, or untick the semester.";
      }
    }
    if (!total) next.form = "Add at least one subject.";
    setErrors(next);
    const yearErrors = Object.keys(next.years!);
    if (yearErrors.length) setTab(yearErrors[0].split("-")[0] as RetakeType);
    if (!next.student && !next.form && !yearErrors.length && student) {
      setFailures([]);
      void run(student.id);
    }
  };

  const retakeCount = countSubjects(drafts.retake);
  const addCount = countSubjects(drafts.add);

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      dismissible={!pending}
      title="Add subjects"
      description="Fill one or both tabs. Each subject is saved for the semesters ticked in its year."
      footer={
        <>
          <span className="mr-auto self-center text-sm text-fg-muted">
            {retakeCount + addCount} subject{retakeCount + addCount === 1 ? "" : "s"}
          </span>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="retake-entry-form" loading={pending} loadingText="Saving…">
            Save
          </Button>
        </>
      }
    >
      <form id="retake-entry-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <SubjectSuggestions id={listId} names={suggestions.data} />
        <StudentPicker value={student} onChange={setStudent} error={errors.student} disabled={pending || !!initialStudent} />

        {(errors.form || failures.length > 0) && (
          <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {errors.form}
            {failures.length > 0 && (
              <>
                <p className="font-medium">These were not saved:</p>
                <ul className="mt-1 list-disc pl-5">
                  {failures.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}

        <Tabs
          variant="segmented"
          label="Type"
          value={tab}
          onChange={setTab}
          items={[
            { value: "retake", icon: RotateCcw, label: `Retake Subject${retakeCount ? ` (${retakeCount})` : ""}` },
            { value: "add", icon: BookPlus, label: `Add Subject${addCount ? ` (${addCount})` : ""}` },
          ]}
        />

        <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
          <Select
            label="Studied with batch"
            hint="The batch the student sits these classes with."
            options={batchOptions}
            value={draft.batchId}
            onValueChange={(v) => setTypeField({ batchId: v })}
            disabled={pending}
          />
          <Input label="Note" value={draft.note} maxLength={500} onChange={(e) => setTypeField({ note: e.target.value })} disabled={pending} />
        </div>

        <div className="flex flex-col gap-3">
          {RETAKE_YEARS.map((year) => (
            <YearSection
              key={`${tab}-${year}`}
              year={year}
              value={draft.years[year]}
              listId={listId}
              error={errors.years?.[`${tab}-${year}`]}
              disabled={pending}
              onChange={(change) => setYear(tab, year, change)}
              onAddTyped={() => addTyped(year)}
            />
          ))}
        </div>
      </form>
    </Modal>
  );
}

function YearSection({
  year,
  value,
  listId,
  error,
  disabled,
  onChange,
  onAddTyped,
}: {
  year: number;
  value: YearDraft;
  listId: string;
  error?: string;
  disabled?: boolean;
  onChange: (change: (y: YearDraft) => YearDraft) => void;
  onAddTyped: () => void;
}) {
  const used = value.subjects.length > 0 || value.semesters.length > 0 || !!value.typing.trim();
  const toggleSemester = (s: number) =>
    onChange((y) => ({ ...y, semesters: y.semesters.includes(s) ? y.semesters.filter((x) => x !== s) : [...y.semesters, s] }));

  return (
    <section
      className={cn(
        "rounded-xl border p-3.5 transition-colors",
        error ? "border-danger/50" : used ? "border-primary/40 bg-primary/[0.03]" : "border-border",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Year {year}</h3>
        <div className="flex gap-1.5" role="group" aria-label={`Year ${year} semesters`}>
          {[1, 2].map((s) => {
            const on = value.semesters.includes(s);
            return (
              <button
                key={s}
                type="button"
                aria-pressed={on}
                disabled={disabled}
                onClick={() => toggleSemester(s)}
                className={cn(
                  "h-8 rounded-lg border px-3 text-[13px] font-medium transition-colors disabled:opacity-50",
                  on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-fg-muted hover:border-border-strong hover:text-fg",
                )}
              >
                {on && <Icon icon={Check} size={13} className="mr-1 inline" />}
                Semester {s}
              </button>
            );
          })}
        </div>
      </div>

      {value.subjects.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {value.subjects.map((subject) => (
            <li key={subject} className="inline-flex items-center gap-1 rounded-full bg-surface-active py-1 pr-1 pl-3 text-sm">
              {subject}
              <button
                type="button"
                disabled={disabled}
                aria-label={`Remove ${subject}`}
                onClick={() => onChange((y) => ({ ...y, subjects: y.subjects.filter((x) => x !== subject) }))}
                className="grid size-5 place-items-center rounded-full text-fg-muted hover:bg-surface-hover hover:text-fg"
              >
                <Icon icon={X} size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex gap-2">
        <input
          list={listId}
          value={value.typing}
          disabled={disabled}
          maxLength={255}
          aria-label={`Year ${year} subject`}
          placeholder="Type a subject, then Enter"
          onChange={(e) => onChange((y) => ({ ...y, typing: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onAddTyped();
            }
          }}
          className={cn(inputClasses, "h-9 flex-1")}
        />
        <Button type="button" variant="outline" size="sm" leftIcon={Plus} onClick={onAddTyped} disabled={disabled || !value.typing.trim()}>
          Add
        </Button>
      </div>
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
    </section>
  );
}

// ---- Edit one saved line ------------------------------------------------------------------------------

export function RetakeEditModal({
  studentId,
  line,
  onClose,
  onSaved,
}: {
  studentId: number;
  line: RetakeLine;
  onClose: () => void;
  onSaved: () => void;
}) {
  const listId = useId();
  const suggestions = useSubjectSuggestions();
  const batchOptions = useBatchOptions();
  const [form, setForm] = useState({
    type: line.type,
    year_level: String(line.year_level),
    semester: String(line.semester),
    subject: line.subject ?? "",
    batchId: line.with_batch_id ? String(line.with_batch_id) : NONE,
    note: line.note ?? "",
  });
  const [subjectError, setSubjectError] = useState<string>();

  const { run, pending, error } = useAsyncAction(
    () =>
      retakesApi.update(studentId, line.id, {
        type: form.type,
        year_level: Number(form.year_level),
        semester: Number(form.semester),
        subject: cleanSubject(form.subject),
        with_batch_id: form.batchId === NONE ? null : Number(form.batchId),
        note: form.note.trim() || null,
      }),
    {
      onSuccess: onSaved,
      onError: (err) => err instanceof ApiError && err.isValidation && setSubjectError(err.fieldError("subject")),
    },
  );

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!cleanSubject(form.subject)) return setSubjectError("Enter a subject.");
    setSubjectError(undefined);
    void run();
  };

  const formError = error && !(error instanceof ApiError && error.isValidation) ? getErrorMessage(error) : null;

  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!pending}
      title="Edit subject"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="retake-edit-form" loading={pending} loadingText="Saving…">
            Save changes
          </Button>
        </>
      }
    >
      <form id="retake-edit-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {formError}
          </p>
        )}
        <SubjectSuggestions id={listId} names={suggestions.data} />
        <Select
          label="Type"
          options={RETAKE_TYPES.map((t) => ({ value: t.id, label: `${t.en} · ${t.kh}` }))}
          value={form.type}
          onValueChange={(v) => setForm({ ...form, type: v as RetakeType })}
          disabled={pending}
        />
        <div className="grid grid-cols-2 gap-3">
          <Select
            label="Year"
            options={RETAKE_YEARS.map((y) => ({ value: String(y), label: `Year ${y}` }))}
            value={form.year_level}
            onValueChange={(v) => setForm({ ...form, year_level: v })}
            disabled={pending}
          />
          <Select
            label="Semester"
            options={[1, 2].map((s) => ({ value: String(s), label: `Semester ${s}` }))}
            value={form.semester}
            onValueChange={(v) => setForm({ ...form, semester: v })}
            disabled={pending}
          />
        </div>
        <Input
          label="Subject"
          required
          list={listId}
          maxLength={255}
          value={form.subject}
          onChange={(e) => setForm({ ...form, subject: e.target.value })}
          error={subjectError}
          disabled={pending}
        />
        <Select label="Studied with batch" options={batchOptions} value={form.batchId} onValueChange={(v) => setForm({ ...form, batchId: v })} disabled={pending} />
        <Input label="Note" maxLength={500} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} disabled={pending} />
      </form>
    </Modal>
  );
}

// ---- Import the "Retake & Add Subject" sheet ------------------------------------------------------------

export function RetakeImportModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const batchOptions = useBatchOptions();
  const [batchId, setBatchId] = useState(NONE);

  return (
    <SheetImportModal
      title="Import Retake & Add Subject"
      sheetName="Retake & Add Subject"
      description="Each semester marked Retake Subject or Add Subject becomes one line. The sheet has no subject names, so the subject is left blank and the row's note is copied in: fill the subject in later."
      addedLabel="added (lines)"
      unit="lines"
      optionsKey={batchId}
      upload={(file, dryRun) => retakesApi.import(file, dryRun, batchId === NONE ? null : Number(batchId))}
      onClose={onClose}
      onImported={onImported}
      options={
        <>
          <Select
            label="Studied with batch"
            hint="The batch whose file this is: these students sit the classes with that batch."
            options={batchOptions}
            value={batchId}
            onValueChange={setBatchId}
          />
          <p className="text-xs text-fg-muted">
            The student must already be registered. Rows for students not found are rejected: download them to check. Importing the same file twice adds nothing new.
          </p>
        </>
      }
    />
  );
}
