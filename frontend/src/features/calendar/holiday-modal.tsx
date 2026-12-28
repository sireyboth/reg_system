"use client";

import { useState, type FormEvent } from "react";
import { Button, Input, Modal, useToast } from "@/components/ui";
import { Callout } from "@/features/exams/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { calendarApi, type Holiday, type HolidayInput } from "./api";

/** Adds or changes one day of public holiday; it shows on every batch's calendar. */
export function HolidayModal({ value, date, onClose, onSaved }: { value: Holiday | null; date: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState<HolidayInput>(() => ({ date: value?.date ?? date, name_en: value?.name_en ?? "", name_km: value?.name_km ?? "" }));
  const set = (key: keyof HolidayInput) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const save = useAsyncAction(() => (value ? calendarApi.updateHoliday(value.id, form) : calendarApi.addHoliday(form)), {
    onSuccess: () => {
      toast.success("Holiday saved");
      onSaved();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.run();
  };

  return (
    <Modal
      open
      title={value ? "Edit holiday" : "Add holiday"}
      onClose={onClose}
      dismissible={!save.pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.pending}>Cancel</Button>
          <Button type="submit" form="holiday-form" loading={save.pending} disabled={!form.date || !form.name_en.trim() || !form.name_km.trim()}>Save</Button>
        </>
      }
    >
      <form id="holiday-form" onSubmit={submit} className="space-y-4">
        {!!save.error && <Callout tone="danger">{getErrorMessage(save.error)}</Callout>}
        <Input id="holiday-date" type="date" required label="Date" value={form.date} onChange={set("date")} />
        <Input id="holiday-en" required label="Name in English" maxLength={200} value={form.name_en} onChange={set("name_en")} />
        <Input id="holiday-km" required label="Name in Khmer" maxLength={200} value={form.name_km} onChange={set("name_km")} lang="km" />
      </form>
    </Modal>
  );
}
