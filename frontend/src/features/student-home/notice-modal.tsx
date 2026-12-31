"use client";

import { useState, type FormEvent } from "react";
import { Button, Input, Modal, useToast } from "@/components/ui";
import { todayIso } from "@/features/calendar/events";
import { Callout } from "@/features/exams/ui";
import { Textarea } from "@/features/students/shared";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { studentHomeApi, type Notice, type NoticeInput } from "./api";

const inOneWeek = () => new Date(Date.parse(todayIso()) + 7 * 86_400_000).toISOString().slice(0, 10);

/** Writes or changes one notice of /home. */
export function NoticeModal({ value, onClose, onSaved }: { value: Notice | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState<NoticeInput>(() => ({
    title_km: value?.title_km ?? "",
    title_en: value?.title_en ?? "",
    body_km: value?.body_km ?? "",
    body_en: value?.body_en ?? "",
    starts_on: value?.starts_on ?? todayIso(),
    ends_on: value?.ends_on ?? inOneWeek(),
  }));
  const set = (key: keyof NoticeInput) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const save = useAsyncAction(() => (value ? studentHomeApi.updateNotice(value.id, form) : studentHomeApi.addNotice(form)), {
    onSuccess: () => {
      toast.success(value ? "Notice saved" : "Notice added");
      onSaved();
    },
  });
  const fieldError = (key: keyof NoticeInput) => (save.error instanceof ApiError ? save.error.fieldError(key) : undefined);
  const wrongDays = !!form.starts_on && !!form.ends_on && form.ends_on < form.starts_on;
  const ready = form.title_km.trim() && form.body_km.trim() && form.starts_on && form.ends_on && !wrongDays;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) void save.run();
  };

  return (
    <Modal
      open
      title={value ? "Edit notice" : "New notice"}
      description="Every student and parent who opens the home page can read it. Do not write a student's name or ID."
      onClose={onClose}
      dismissible={!save.pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.pending}>Cancel</Button>
          <Button type="submit" form="notice-form" loading={save.pending} disabled={!ready}>{value ? "Save" : "Add notice"}</Button>
        </>
      }
    >
      <form id="notice-form" onSubmit={submit} className="space-y-4">
        {!!save.error && !(save.error instanceof ApiError && save.error.isValidation) && <Callout tone="danger">{getErrorMessage(save.error)}</Callout>}
        <Input id="notice-title-km" lang="km" required label="Title in Khmer" maxLength={120} value={form.title_km} onChange={set("title_km")} error={fieldError("title_km")} />
        <Textarea id="notice-body-km" lang="km" required label="Text in Khmer" hint="Required. One or two short sentences." maxLength={500} rows={3} value={form.body_km} onChange={set("body_km")} error={fieldError("body_km")} />
        <Input id="notice-title-en" label="Title in English" hint="Optional. Left empty, the Khmer text shows in English too." maxLength={120} value={form.title_en} onChange={set("title_en")} error={fieldError("title_en")} />
        <Textarea id="notice-body-en" label="Text in English" maxLength={500} rows={3} value={form.body_en} onChange={set("body_en")} error={fieldError("body_en")} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input id="notice-from" type="date" required label="First day" value={form.starts_on} onChange={set("starts_on")} error={fieldError("starts_on")} />
          <Input id="notice-to" type="date" required label="Last day" hint="It disappears by itself after this day." value={form.ends_on} min={form.starts_on} onChange={set("ends_on")} error={wrongDays ? "The last day cannot be before the first day." : fieldError("ends_on")} />
        </div>
      </form>
    </Modal>
  );
}
