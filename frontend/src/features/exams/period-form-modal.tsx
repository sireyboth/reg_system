"use client";

import { useState, type FormEvent } from "react";
import { Button, Input, Modal } from "@/components/ui";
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
    title: period?.title ?? "",
    term_title: period?.term_title ?? "",
    start_date: period?.start_date ?? "",
    end_date: period?.end_date ?? "",
    note: period?.note ?? "",
  });
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const { run, pending, error } = useAsyncAction(
    () => {
      const input = {
        title: form.title.trim(),
        term_title: form.term_title.trim() || null,
        start_date: form.start_date,
        end_date: form.end_date || form.start_date,
        note: form.note.trim() || null,
      };
      return period ? examsApi.updatePeriod(period.id, input) : examsApi.createPeriod(input);
    },
    { onSuccess: onSaved },
  );
  const fieldError = (k: string) => (error instanceof ApiError ? error.fieldError(k) : undefined);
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
      </form>
    </Modal>
  );
}
