"use client";

import { useState, type FormEvent } from "react";
import { Button, Checkbox, Input, Modal } from "@/components/ui";
import { ChoiceSelect, toOptions, useLookups } from "@/features/students/shared";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { examsApi, type ExamPeriodDetail, type ExamPeriodSummary } from "./api";

/** Create or edit an exam period's title, term line and dates. */
export function PeriodFormModal({
  period,
  onClose,
  onSaved,
}: {
  period: ExamPeriodSummary | null;
  onClose: () => void;
  onSaved: (period: ExamPeriodDetail) => void;
}) {
  const [form, setForm] = useState({
    campus_id: period?.campus_id ? String(period.campus_id) : "",
    title: period?.title ?? "",
    term_title: period?.term_title ?? "",
    start_date: period?.start_date ?? "",
    end_date: period?.end_date ?? "",
    note: period?.note ?? "",
  });
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const [removeScheduled, setRemoveScheduled] = useState(false);
  const lookups = useLookups();
  const campusOptions = toOptions(lookups.data?.campuses);
  // A user with a single campus does not need to pick: it is chosen for them.
  const campusId = form.campus_id || (campusOptions.length === 1 ? campusOptions[0].value : "");
  const { run, pending, error } = useAsyncAction(
    () => {
      const input = {
        campus_id: Number(campusId),
        title: form.title.trim(),
        term_title: form.term_title.trim() || null,
        start_date: form.start_date,
        end_date: form.end_date || form.start_date,
        note: form.note.trim() || null,
      };
      return period ? examsApi.updatePeriod(period.id, input, removeScheduled) : examsApi.createPeriod(input);
    },
    { onSuccess: onSaved },
  );
  const fieldError = (k: string) => (error instanceof ApiError ? error.fieldError(k) : undefined);
  // The dates were changed so that days with scheduled exams fall outside; offer to unschedule them.
  const blockedByScheduled = !!period && !!fieldError("start_date")?.includes("already scheduled");
  const generalError = error && !(error instanceof ApiError && error.isValidation) ? getErrorMessage(error) : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run();
  };

  return (
    <Modal
      open
      size="lg"
      title={period ? "Edit exam period" : "New exam period"}
      description={period ? undefined : "The four default time slots are added for you. You can change them afterwards."}
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="exam-period-form" loading={pending} loadingText="Saving…">
            {period ? "Save" : "Create"}
          </Button>
        </>
      }
    >
      <form id="exam-period-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {generalError && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg sm:col-span-2">
            {generalError}
          </p>
        )}
        <ChoiceSelect
          label="Campus"
          required
          value={campusId}
          onChange={set("campus_id")}
          options={campusOptions}
          placeholder={lookups.loading ? "Loading…" : "Choose a campus"}
          hint="Only users of this campus can see and manage this exam period."
          error={fieldError("campus_id")}
          disabled={pending}
          containerClassName="sm:col-span-2"
        />
        <Input
          label="Exam title"
          required
          placeholder="បញ្ជីរាយនាមសាស្ត្រាចារ្យកែវិញ្ញាសាប្រឡងសងលើកទី១"
          hint="Printed as the first title line of the roster."
          value={form.title}
          onChange={(e) => set("title")(e.target.value)}
          error={fieldError("title")}
          containerClassName="sm:col-span-2"
        />
        <Input
          label="Term line"
          placeholder="ឆ្នាំទី១ ឆមាសទី២ ជំនាន់២៣"
          hint="Printed under the title."
          value={form.term_title}
          onChange={(e) => set("term_title")(e.target.value)}
          error={fieldError("term_title")}
          containerClassName="sm:col-span-2"
        />
        <Input label="First exam day" type="date" required value={form.start_date} onChange={(e) => set("start_date")(e.target.value)} error={fieldError("start_date")} />
        <Input
          label="Last exam day"
          type="date"
          required
          min={form.start_date || undefined}
          value={form.end_date}
          onChange={(e) => set("end_date")(e.target.value)}
          error={fieldError("end_date")}
          hint="Leave as the first day for a one-day exam."
        />
        <Input label="Note" value={form.note} onChange={(e) => set("note")(e.target.value)} error={fieldError("note")} containerClassName="sm:col-span-2" />
        {blockedByScheduled && (
          <Checkbox
            className="rounded-md border border-border bg-surface-muted px-3 py-2 sm:col-span-2"
            checked={removeScheduled}
            onCheckedChange={setRemoveScheduled}
            label="Added by mistake: remove those days and unschedule their exams."
            description="The seats on those days are cleared. The students stay registered and go back to unplaced."
          />
        )}
      </form>
    </Modal>
  );
}
