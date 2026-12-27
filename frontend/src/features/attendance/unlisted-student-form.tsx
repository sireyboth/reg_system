"use client";

import { useState, type FormEvent } from "react";
import { UserPlus } from "@/components/icons";
import { Button, Input, Select, useToast } from "@/components/ui";
import { toOptions, useLookups } from "@/features/students/shared";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { attendanceApi, type AttendanceClass, type ClassDetail } from "./api";

/** Type in one student who is not in the main list (very old batches). Used by attendance only. */
export function UnlistedStudentForm({ item, onAdded }: { item: AttendanceClass; onAdded: (d: ClassDetail) => void }) {
  const toast = useToast();
  const lookups = useLookups();
  const [form, setForm] = useState({ student_code: "", name_en: "", name_kh: "", gender: "", major_id: "" });
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  // A class of chosen majors gives the major itself; a class of every major has to ask.
  const askMajor = item.major_ids.length !== 1;
  const majors = (lookups.data?.majors ?? []).filter((m) => !item.major_ids.length || item.major_ids.includes(m.id));
  const ready = form.student_code.trim() && form.name_en.trim() && form.gender && (!askMajor || form.major_id);

  const add = useAsyncAction(() => attendanceApi.addUnlisted(item.id, { ...form, major_id: form.major_id ? Number(form.major_id) : null }), {
    onSuccess: (r) => {
      toast.success("Student added", { description: item.subject });
      onAdded(r.data);
    },
    onError: (e) => toast.error("Could not add the student", { description: getErrorMessage(e) }),
  });

  return (
    <form
      className="space-y-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (ready && !add.pending) void add.run();
      }}
    >
      <p className="text-sm text-fg-muted">Only for a student who is not in the main list. They appear in class lists and scores, not in the student list or reports.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input id="unlisted-id" label="Student ID" maxLength={30} required value={form.student_code} onChange={(e) => set("student_code")(e.target.value)} />
        <Select aria-label="Sex" placeholder="Sex" value={form.gender} onValueChange={set("gender")} options={[{ value: "M", label: "Male" }, { value: "F", label: "Female" }]} />
        <Input id="unlisted-name-en" label="Name in English" maxLength={100} required value={form.name_en} onChange={(e) => set("name_en")(e.target.value)} />
        <Input id="unlisted-name-kh" label="Name in Khmer (optional)" maxLength={100} value={form.name_kh} onChange={(e) => set("name_kh")(e.target.value)} />
        {askMajor && <Select aria-label="Major" placeholder="Major" value={form.major_id} onValueChange={set("major_id")} options={toOptions(majors)} />}
      </div>
      <Button type="submit" leftIcon={UserPlus} loading={add.pending} disabled={!ready}>
        Add to this class
      </Button>
    </form>
  );
}
