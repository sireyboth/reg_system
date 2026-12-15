"use client";

import { useState } from "react";
import { Button, Combobox, Input, Modal, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { examsApi, type Candidate, type ExamSubject, type Lecturer } from "./api";

const EMPTY = { student_code: "", full_name: "", phone: "", major: "", batch: "", subject_id: "", lecturer_id: "" };

/**
 * Adds one student x subject by hand, for a student who missed the import file. With `candidate` it adds a
 * subject to that student; without, it adds a new student (a Student ID already in the exam just gets the
 * subject). The subject starts as not paid, like an imported one.
 */
export function AddRegistrationDialog({
  periodId,
  candidate,
  onClose,
  onAdded,
}: {
  periodId: number;
  candidate?: Candidate;
  onClose: () => void;
  onAdded: (c: Candidate) => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState({ ...EMPTY, student_code: candidate?.student_code ?? "" });
  const set = (key: keyof typeof EMPTY) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const subjects = useRequest((s) => examsApi.setupList<ExamSubject>("subjects", s), "subjects");
  const lecturers = useRequest((s) => examsApi.setupList<Lecturer>("lecturers", s), "lecturers");

  // Subjects the student already has are left out of the list.
  const taken = new Set(candidate?.subjects.map((s) => s.subject));
  const subjectOptions = (subjects.data ?? [])
    .filter((s) => s.is_active && !taken.has(s.name_en))
    .map((s) => ({ value: String(s.id), label: s.name_kh ? `${s.name_en} · ${s.name_kh}` : s.name_en }));
  const lecturerOptions = [
    { value: "none", label: "No lecturer" },
    ...(lecturers.data ?? []).filter((l) => l.is_active).map((l) => ({ value: String(l.id), label: l.name_kh ? `${l.name_en} · ${l.name_kh}` : l.name_en })),
  ];

  const add = useAsyncAction(
    () =>
      examsApi.addRegistration(periodId, {
        student_code: form.student_code.trim(),
        full_name: form.full_name.trim() || undefined,
        phone: form.phone.trim() || undefined,
        major: form.major.trim() || undefined,
        batch: form.batch.trim() || undefined,
        subject_id: Number(form.subject_id),
        lecturer_id: form.lecturer_id && form.lecturer_id !== "none" ? Number(form.lecturer_id) : null,
      }),
    {
      onSuccess: (c) => {
        toast.success(candidate ? "Subject added" : "Student added", { description: `${c.full_name} · not paid yet` });
        onAdded(c);
        onClose();
      },
      onError: (err) => {
        if (!(err instanceof ApiError && err.isValidation)) toast.error("Not added", { description: getErrorMessage(err) });
      },
    },
  );
  const fieldError = (key: string) => (add.error instanceof ApiError ? add.error.fieldError(key) : undefined);
  const ready = form.student_code.trim() !== "" && form.subject_id !== "" && (candidate || form.full_name.trim() !== "");

  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!add.pending}
      title={candidate ? `Add a subject for ${candidate.full_name}` : "Add a student"}
      description={
        candidate
          ? `${candidate.student_code} · The subject starts as not paid.`
          : "For a student missing from the import file. If the Student ID is already in this exam, the subject is added to that student."
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={add.pending}>
            Cancel
          </Button>
          <Button type="submit" form="add-registration" loading={add.pending} loadingText="Adding…" disabled={!ready}>
            {candidate ? "Add subject" : "Add student"}
          </Button>
        </>
      }
    >
      <form
        id="add-registration"
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) void add.run();
        }}
      >
        {!candidate && (
          <>
            <Input
              label="Student ID"
              required
              value={form.student_code}
              onChange={(e) => set("student_code")(e.target.value)}
              hint="Type it exactly as on the invoice, leading zeros included."
              error={fieldError("student_code")}
              autoFocus
            />
            <Input label="Full name" required value={form.full_name} onChange={(e) => set("full_name")(e.target.value)} error={fieldError("full_name")} />
            <Input label="Phone" value={form.phone} onChange={(e) => set("phone")(e.target.value)} inputMode="tel" error={fieldError("phone")} />
            <Input label="Major" value={form.major} onChange={(e) => set("major")(e.target.value)} error={fieldError("major")} />
            <Input label="Batch" value={form.batch} onChange={(e) => set("batch")(e.target.value)} error={fieldError("batch")} />
          </>
        )}
        <Combobox
          label="Subject"
          required
          placeholder={subjects.loading ? "Loading…" : subjectOptions.length ? "Type a subject name…" : "No subjects left to add"}
          emptyText="No subject matches. Add it under Exam Setup first."
          options={subjectOptions}
          value={form.subject_id}
          onValueChange={set("subject_id")}
          disabled={subjects.loading || subjectOptions.length === 0}
          error={fieldError("subject_id") ?? (subjects.error ? "Subjects could not be loaded." : undefined)}
          containerClassName={candidate ? "sm:col-span-2" : undefined}
        />
        <Combobox
          label="Lecturer"
          placeholder={lecturers.loading ? "Loading…" : "Type a lecturer name…"}
          emptyText="No lecturer matches. Add them under Exam Setup first."
          options={lecturerOptions}
          value={form.lecturer_id}
          onValueChange={set("lecturer_id")}
          disabled={lecturers.loading}
          error={fieldError("lecturer_id")}
          containerClassName="sm:col-span-2"
        />
        <p className="text-xs text-fg-muted sm:col-span-2">A subject or lecturer that is not in the list is added under Exam Setup first.</p>
      </form>
    </Modal>
  );
}
