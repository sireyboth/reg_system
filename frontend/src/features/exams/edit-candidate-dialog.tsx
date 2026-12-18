"use client";

import { useState } from "react";
import { Button, Input, Modal, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { examsApi, type Candidate } from "./api";

/**
 * Corrects one exam student's details (a typo in the import file). Their subjects and payments are kept.
 * The Student ID matters: students look up their seat by it on the public page.
 */
export function EditCandidateDialog({
  periodId,
  candidate,
  onClose,
  onSaved,
}: {
  periodId: number;
  candidate: Candidate;
  onClose: () => void;
  onSaved: (c: Candidate) => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState({
    student_code: candidate.student_code,
    full_name: candidate.full_name,
    phone: candidate.phone ?? "",
    major: candidate.major ?? "",
    batch: candidate.batch ?? "",
  });
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const save = useAsyncAction(
    () =>
      examsApi.updateCandidate(periodId, candidate.id, {
        student_code: form.student_code.trim(),
        full_name: form.full_name.trim(),
        phone: form.phone.trim() || null,
        major: form.major.trim() || null,
        batch: form.batch.trim() || null,
      }),
    {
      onSuccess: (c) => {
        toast.success("Student saved", { description: c.full_name });
        onSaved(c);
        onClose();
      },
      onError: (err) => {
        if (!(err instanceof ApiError && err.isValidation)) toast.error("Not saved", { description: getErrorMessage(err) });
      },
    },
  );
  const fieldError = (key: string) => (save.error instanceof ApiError ? save.error.fieldError(key) : undefined);
  const ready = form.student_code.trim() !== "" && form.full_name.trim() !== "";
  const codeChanged = form.student_code.trim() !== candidate.student_code;

  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!save.pending}
      title={`Edit ${candidate.full_name}`}
      description="Fix the student's details. Their subjects and payments stay as they are."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button type="submit" form="edit-candidate" loading={save.pending} loadingText="Saving…" disabled={!ready}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="edit-candidate"
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) void save.run();
        }}
      >
        <Input
          label="Student ID"
          required
          value={form.student_code}
          onChange={(e) => set("student_code")(e.target.value)}
          hint={codeChanged ? "Students find their seat by this ID. Make sure it matches the invoice." : "Type it exactly as on the invoice, leading zeros included."}
          error={fieldError("student_code")}
          autoFocus
        />
        <Input label="Full name" required value={form.full_name} onChange={(e) => set("full_name")(e.target.value)} error={fieldError("full_name")} />
        <Input label="Phone" value={form.phone} onChange={(e) => set("phone")(e.target.value)} inputMode="tel" error={fieldError("phone")} />
        <Input label="Major" value={form.major} onChange={(e) => set("major")(e.target.value)} error={fieldError("major")} />
        <Input label="Batch" value={form.batch} onChange={(e) => set("batch")(e.target.value)} error={fieldError("batch")} containerClassName="sm:col-span-2" />
      </form>
    </Modal>
  );
}
