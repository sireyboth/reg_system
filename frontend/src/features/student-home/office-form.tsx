"use client";

import { useState, type FormEvent } from "react";
import { Button, Card, Checkbox, ErrorState, Input, Skeleton, useToast } from "@/components/ui";
import { Callout } from "@/features/exams/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { studentHomeApi, type OfficeInfo, type OfficeInfoAnswer } from "./api";

/** Opening hours and the office's place at each campus, for "Visit the office" on /home. */
export function OfficePanel() {
  const { data, error, refetch } = useRequest((signal) => studentHomeApi.office(signal), "office-info");
  if (data) return <OfficeForm answer={data} />;
  return <Card>{error ? <ErrorState compact error={error} onRetry={refetch} /> : <Skeleton className="h-64" />}</Card>;
}

function OfficeForm({ answer }: { answer: OfficeInfoAnswer }) {
  const toast = useToast();
  const { can } = useAuth();
  const locked = !can("student-home.update");
  const [form, setForm] = useState<OfficeInfo>(answer.data);
  const save = useAsyncAction(() => studentHomeApi.saveOffice(form), { onSuccess: () => toast.success("Saved", { description: "Students see it now." }) });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.run();
  };
  const placeOf = (id: number) => form.places.find((p) => p.campus_id === id) ?? { campus_id: id, place_km: null, place_en: null };
  const setPlace = (id: number, key: "place_km" | "place_en", text: string) =>
    setForm((f) => ({ ...f, places: [...f.places.filter((p) => p.campus_id !== id), { ...placeOf(id), [key]: text }] }));

  return (
    <Card>
      <form onSubmit={submit} className="max-w-3xl space-y-6">
        {!!save.error && <Callout tone="danger">{getErrorMessage(save.error)}</Callout>}
        <fieldset disabled={locked || save.pending} className="space-y-4">
          <legend className="mb-3 font-semibold">Opening hours</legend>
          <Input id="office-weekday" label="Monday to Friday" placeholder="7:30 - 11:30, 14:00 - 17:00" maxLength={80} value={form.weekday_hours ?? ""} onChange={(e) => setForm((f) => ({ ...f, weekday_hours: e.target.value }))} />
          <Input id="office-weekend" label="Saturday and Sunday" placeholder="8:00 - 11:30" maxLength={80} disabled={form.weekend_closed} value={form.weekend_closed ? "" : (form.weekend_hours ?? "")} onChange={(e) => setForm((f) => ({ ...f, weekend_hours: e.target.value }))} />
          <Checkbox id="office-closed" label="Closed on Saturday and Sunday" disabled={locked || save.pending} checked={form.weekend_closed} onCheckedChange={(on) => setForm((f) => ({ ...f, weekend_closed: on }))} />
        </fieldset>
        <fieldset disabled={locked || save.pending} className="space-y-4">
          <legend className="font-semibold">Where the office is</legend>
          <p className="text-sm text-fg-muted">Building, floor and room. A campus left empty is not shown to students.</p>
          {answer.campuses.map((c) => (
            <div key={c.id} className="grid gap-3 rounded-xl border border-border p-3.5 sm:grid-cols-2">
              <p className="text-sm font-semibold sm:col-span-2">{c.name_en}</p>
              <Input id={`place-km-${c.id}`} lang="km" label="In Khmer" maxLength={150} value={placeOf(c.id).place_km ?? ""} onChange={(e) => setPlace(c.id, "place_km", e.target.value)} />
              <Input id={`place-en-${c.id}`} label="In English" placeholder="Building A, ground floor, room 101" maxLength={150} value={placeOf(c.id).place_en ?? ""} onChange={(e) => setPlace(c.id, "place_en", e.target.value)} />
            </div>
          ))}
        </fieldset>
        {!locked && <Button type="submit" loading={save.pending} loadingText="Saving…">Save</Button>}
      </form>
    </Card>
  );
}
