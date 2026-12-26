"use client";

import { useState, type FormEvent } from "react";
import { CalendarDays, Pencil, Plus, Trash } from "@/components/icons";
import { Button, Card, ConfirmationDialog, EmptyState, ErrorState, IconButton, Input, Modal, Select, Skeleton, useToast } from "@/components/ui";
import { Callout } from "@/features/exams/ui";
import { ChoiceSelect, formatDate, toOptions, useLookups } from "@/features/students/shared";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { attendanceApi, type CalendarTerm, type TermDates } from "./api";

/** "1 Dec 2026 → 31 Mar 2027". */
export const termText = (t: Pick<TermDates, "starts_on" | "ends_on">) => `${formatDate(t.starts_on)} → ${formatDate(t.ends_on)}`;

const whoText = (yearLevel: number) => (yearLevel ? `Year ${yearLevel} only` : "Every year");

/** The office sets the dates of each semester here, once. Classes, and lecturers above all, take them from it. */
export function AcademicCalendar() {
  const toast = useToast();
  const request = useRequest((signal) => attendanceApi.terms(signal), "attendance-terms");
  const [fresh, setFresh] = useState<CalendarTerm[] | null>(null);
  const [editing, setEditing] = useState<CalendarTerm | "new" | null>(null);
  const [deleting, setDeleting] = useState<CalendarTerm | null>(null);
  const terms = fresh ?? request.data;

  return (
    <Card
      title="Academic calendar"
      description="When each semester starts and ends. Set it once here: lecturers do not type term dates, their classes take these."
      actions={
        <Button size="sm" leftIcon={Plus} onClick={() => setEditing("new")}>
          Add semester
        </Button>
      }
    >
      {request.error && !terms ? (
        <ErrorState compact error={request.error} onRetry={request.refetch} />
      ) : !terms ? (
        <Skeleton className="h-24 rounded-xl" />
      ) : terms.length === 0 ? (
        <EmptyState compact icon={CalendarDays} title="No semester yet" description="Lecturers cannot add a class until its semester is here." />
      ) : (
        <ul className="divide-y divide-border">
          {terms.map((t) => (
            <li key={t.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  Semester {t.semester} · {t.academic_year}
                  <span className="ml-2 rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium text-fg-muted">{whoText(t.year_level)}</span>
                </p>
                <p className="text-sm tabular-nums">{termText(t)}</p>
                <p className="text-xs text-fg-muted">
                  {t.makeup_starts_on && t.makeup_ends_on ? `Make-up classes ${termText({ starts_on: t.makeup_starts_on, ends_on: t.makeup_ends_on })} · ` : ""}
                  {t.classes_count} {t.classes_count === 1 ? "class uses" : "classes use"} these dates
                </p>
              </div>
              <IconButton icon={Pencil} label={`Edit semester ${t.semester}, ${t.academic_year}`} onClick={() => setEditing(t)} />
              <IconButton icon={Trash} label={`Remove semester ${t.semester}, ${t.academic_year}`} onClick={() => setDeleting(t)} />
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <TermModal
          value={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(list) => {
            setFresh(list);
            setEditing(null);
            toast.success("Academic calendar saved");
          }}
        />
      )}
      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        tone="danger"
        title="Remove this semester?"
        description={deleting?.classes_count ? `Its ${deleting.classes_count} classes keep the dates they have, but no longer follow the calendar.` : "No class uses it."}
        confirmLabel="Remove"
        onConfirm={async () => {
          if (deleting) setFresh(await attendanceApi.deleteTerm(deleting.id));
        }}
      />
    </Card>
  );
}

function TermModal({ value, onClose, onSaved }: { value: CalendarTerm | null; onClose: () => void; onSaved: (terms: CalendarTerm[]) => void }) {
  const lookups = useLookups();
  const L = lookups.data;
  const [year, setYear] = useState<string | null>(null);
  const [semester, setSemester] = useState("1");
  const [level, setLevel] = useState("0");
  const [dates, setDates] = useState({ starts_on: value?.starts_on ?? "", ends_on: value?.ends_on ?? "", makeup_starts_on: value?.makeup_starts_on ?? "", makeup_ends_on: value?.makeup_ends_on ?? "" });
  const yearId = year ?? String(L?.academic_years.find((y) => y.is_current)?.id ?? "");
  const save = useAsyncAction(
    () => {
      const input = { ...dates, makeup_starts_on: dates.makeup_starts_on || null, makeup_ends_on: dates.makeup_ends_on || null };
      return value ? attendanceApi.updateTerm(value.id, input) : attendanceApi.addTerm({ ...input, academic_year_id: Number(yearId), semester: Number(semester), year_level: Number(level) });
    },
    { onSuccess: onSaved },
  );
  const invalid = save.error instanceof ApiError && save.error.isValidation ? save.error : null;
  const err = (field: string) => invalid?.fieldError(field);
  const date = (field: keyof typeof dates, label: string, required = false) => (
    <Input id={`term-${field}`} type="date" required={required} label={label} value={dates[field]} onChange={(e) => setDates((d) => ({ ...d, [field]: e.target.value }))} error={err(field)} />
  );
  const range = (count = 0) => Array.from({ length: count }, (_, i) => String(i + 1));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.run();
  };

  return (
    <Modal
      open
      title={value ? `Semester ${value.semester} · ${value.academic_year}` : "Add semester"}
      description={value ? whoText(value.year_level) : "Choose the semester and its dates."}
      onClose={onClose}
      dismissible={!save.pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button type="submit" form="term-form" loading={save.pending} disabled={!value && !yearId}>
            Save
          </Button>
        </>
      }
    >
      <form id="term-form" onSubmit={submit} className="space-y-4">
        {!!save.error && !invalid && <Callout tone="danger">{getErrorMessage(save.error)}</Callout>}
        {value && value.classes_count > 0 && (
          <Callout tone="info">{value.classes_count === 1 ? "The class that uses" : `The ${value.classes_count} classes that use`} these dates will get the new ones.</Callout>
        )}
        {!value && (
          <div className="grid gap-4 sm:grid-cols-3">
            <ChoiceSelect required label="Academic year" value={yearId} onChange={setYear} options={toOptions(L?.academic_years)} error={err("academic_year_id")} />
            <Select label="Semester" value={semester} onValueChange={setSemester} options={range(L?.semesters_per_year).map((n) => ({ value: n, label: n }))} error={err("semester")} />
            <Select label="For" value={level} onValueChange={setLevel} options={[{ value: "0", label: "Every year" }, ...range(L?.max_year_level).map((n) => ({ value: n, label: `Year ${n} only` }))]} error={err("year_level")} />
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {date("starts_on", "Semester starts", true)}
          {date("ends_on", "Semester ends", true)}
          {date("makeup_starts_on", "Make-up classes from (optional)")}
          {date("makeup_ends_on", "Make-up classes to (optional)")}
        </div>
      </form>
    </Modal>
  );
}
