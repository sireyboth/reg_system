"use client";

import { useState, type FormEvent } from "react";
import { Button, Input, Modal, useToast } from "@/components/ui";
import { Callout } from "@/features/exams/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { attendanceApi, type GradeMax, type GradeSheet } from "./api";

const PARTS: { part: keyof GradeMax; label: string; hint?: string }[] = [
  { part: "attendance", label: "Attendance" },
  { part: "homework", label: "Homework / test / quiz", hint: "Each quiz is out of this; the average counts." },
  { part: "assignment", label: "Assignment / project" },
  { part: "midterm", label: "Mid-term exam" },
  { part: "final", label: "Semester exam" },
];
const FULL = 100;

/** The lecturer's own split of the 100 marks. It can only be saved at exactly 100; the server checks it again. */
export function GradeMaxModal({ classId, sheet, onClose, onSaved }: { classId: number; sheet: GradeSheet; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const text = (max: GradeMax) => Object.fromEntries(PARTS.map(({ part }) => [part, String(max[part])])) as Record<keyof GradeMax, string>;
  const [form, setForm] = useState(() => text(sheet.max));
  const numbers = Object.fromEntries(PARTS.map(({ part }) => [part, Number(form[part] || 0)])) as GradeMax;
  const total = PARTS.reduce((sum, { part }) => sum + numbers[part], 0);
  const save = useAsyncAction(() => attendanceApi.saveGradeMax(classId, numbers), {
    onSuccess: () => {
      toast.success("Marks saved", { description: "All totals and grades of this class are updated." });
      onSaved();
    },
  });
  const invalid = save.error instanceof ApiError && save.error.isValidation ? save.error : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (total === FULL) void save.run();
  };

  return (
    <Modal
      open
      title="Adjust marks"
      description="Choose how many marks each part gives in this class. Together they must make 100."
      onClose={onClose}
      dismissible={!save.pending}
      footer={
        <>
          <Button variant="ghost" className="mr-auto" disabled={save.pending} onClick={() => setForm(text(sheet.standard_max))}>
            Use standard marks
          </Button>
          <Button variant="outline" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button type="submit" form="grade-max-form" loading={save.pending} disabled={total !== FULL}>
            Save
          </Button>
        </>
      }
    >
      <form id="grade-max-form" onSubmit={submit} className="space-y-4">
        {!!save.error && !invalid && (
          <p role="alert" className="text-sm text-danger">
            {getErrorMessage(save.error)}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {PARTS.map(({ part, label, hint }) => (
            <Input
              key={part}
              id={`grade-max-${part}`}
              label={label}
              hint={hint}
              inputMode="numeric"
              maxLength={3}
              value={form[part]}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setForm((f) => ({ ...f, [part]: e.target.value.replace(/\D/g, "") }))}
              error={invalid?.fieldError(part)}
            />
          ))}
        </div>
        <div aria-live="polite">
          <Callout tone={total === FULL ? "success" : "warning"} title={`Total: ${total} / ${FULL}`}>
            {total === FULL ? "Ready to save." : total < FULL ? `Add ${FULL - total} more to reach ${FULL}.` : `Take away ${total - FULL} to come back to ${FULL}.`}
          </Callout>
        </div>
        <p className="text-xs text-fg-muted">Put 0 for a part you do not use. Attendance counted from the marks changes by itself; scores already typed stay as they are.</p>
      </form>
    </Modal>
  );
}
