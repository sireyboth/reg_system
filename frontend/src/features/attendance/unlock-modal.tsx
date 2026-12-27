"use client";

import { useState, type FormEvent } from "react";
import { Trash } from "@/components/icons";
import { Button, Input, Modal, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { attendanceApi, type ClassDetail } from "./api";
import { dayText, localToday } from "./ui";

/** Office: let the lecturer mark a day whose QR code was never shown, keeping the reason they gave. */
export function UnlockModal({ value, onClose, onSaved }: { value: ClassDetail; onClose: () => void; onSaved: (d: ClassDetail) => void }) {
  const toast = useToast();
  const today = localToday();
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState("");
  const save = useAsyncAction(() => attendanceApi.unlock(value.id, date, reason.trim()), {
    onSuccess: (d) => {
      toast.success("The lecturer can now mark this day");
      setReason("");
      onSaved(d);
    },
  });
  const remove = useAsyncAction((day: string) => attendanceApi.removeUnlock(value.id, day), {
    onSuccess: onSaved,
    onError: (e) => toast.error("Could not lock the day", { description: getErrorMessage(e) }),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (date && reason.trim()) void save.run();
  };

  return (
    <Modal
      open
      title="Allow marking by hand"
      description={value.subject}
      onClose={onClose}
      dismissible={!save.pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.pending}>
            Close
          </Button>
          <Button type="submit" form="unlock-form" loading={save.pending} disabled={!date || !reason.trim()}>
            Allow
          </Button>
        </>
      }
    >
      <form id="unlock-form" onSubmit={submit} className="space-y-4">
        {!!save.error && <p role="alert" className="text-sm text-danger">{getErrorMessage(save.error)}</p>}
        <Input id="unlock-date" type="date" label="Class date" min={value.starts_on} max={today} value={date} onChange={(e) => setDate(e.target.value)} hint={date ? dayText(date) : undefined} />
        <Input id="unlock-reason" label="Lecturer's reason" maxLength={255} required value={reason} onChange={(e) => setReason(e.target.value)} />
      </form>
      {value.unlocks.length > 0 && (
        <ul className="mt-5 divide-y divide-border border-t border-border">
          {value.unlocks.map((u) => (
            <li key={u.date} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="font-medium">{dayText(u.date)}</span>
                <span className="block text-xs text-fg-muted">{u.reason}</span>
              </span>
              <Button size="sm" variant="ghost" leftIcon={Trash} disabled={remove.pending} onClick={() => void remove.run(u.date)}>
                Lock again
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
