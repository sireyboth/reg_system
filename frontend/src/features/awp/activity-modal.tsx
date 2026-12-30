"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Button, ConfirmationDialog, Input, Modal, Select, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { useAuth } from "@/providers/auth-provider";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { awpApi, duplicatesOf, PRIORITIES, STATUSES, UNITS, type Activity, type AwpStatus, type Duplicate } from "./api";
import { Callout } from "@/features/exams/ui";
import { DatePicker } from "./controls";

const DAY = 86_400_000;

/** "2027-01-01" plus "10" days; empty while either is missing. UTC, so a time zone never shifts the day. */
function addDays(start: string, days: string) {
  if (!start || days === "") return "";
  const end = new Date(Date.parse(start) + Number(days) * DAY);
  return Number.isNaN(end.getTime()) ? "" : end.toISOString().slice(0, 10);
}

/** Empty when the end is before the start, so the form asks for the period again. */
function daysBetween(start: string, end: string) {
  const days = Math.round((Date.parse(end) - Date.parse(start)) / DAY);
  return days >= 0 ? String(days) : "";
}

function DateField({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

/** Add or change one row of a unit's plan. The number is given by the system; a heading only needs a name. */
export function ActivityModal({ year, unit, row, headings, onClose, onSaved }: { year: number; unit: number; row: Activity | null; headings: Activity[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const { user } = useAuth();
  const people = useRequest((signal) => awpApi.people(unit, signal), ["awp-people", unit]);
  // Where a new row goes: under a heading (an activity), or under the unit itself (a new heading).
  const [parent, setParent] = useState("");
  const [form, setForm] = useState({
    name: row?.name ?? "",
    person: row?.person ?? "",
    // A member adding an activity is put in charge of it until they choose someone else.
    person_user_id: row ? String(row.person_user_id ?? "") : user?.awp_units?.includes(unit) ? String(user.id) : "",
    expense: row?.expense ?? "",
    priority: row?.priority ?? "Medium",
    status: (row?.status ?? "not_started") as AwpStatus,
    start_date: (row && !row.heading && row.start_date) || "",
    duration_days: row?.duration_days?.toString() ?? "",
    finalized_on: row?.finalized_on ?? "",
    concern_note: row?.concern_note ?? "",
  });
  const [errors, setErrors] = useState<ApiError | null>(null);
  const [removing, setRemoving] = useState(false);
  // Set by the server's warning; saving again then keeps the repeated name on purpose.
  const [duplicates, setDuplicates] = useState<Duplicate[]>([]);
  const set = (key: keyof typeof form) => (value: string) => {
    if (key === "name") setDuplicates([]);
    setForm((f) => ({ ...f, [key]: value }));
  };
  const err = (field: string) => errors?.fieldError(field);
  const heading = row ? row.heading : parent === String(unit);
  // The unit's own people first, then everyone else with their team named.
  const staff = [...(people.data ?? [])].sort((a, b) => Number(b.unit === unit) - Number(a.unit === unit));
  const endDate = addDays(form.start_date, form.duration_days);
  // The plan stores the number of days, so a typed end date is turned into days from the start.
  const setEndDate = (end: string) => set("duration_days")(daysBetween(form.start_date, end));

  const save = useAsyncAction(
    () => {
      const input = {
        name: form.name.trim(),
        person: form.person.trim() || null,
        person_user_id: form.person_user_id ? Number(form.person_user_id) : null,
        expense: form.expense.trim() || null,
        priority: form.priority,
        status: form.status,
        start_date: form.start_date || null,
        duration_days: form.duration_days === "" ? null : Number(form.duration_days),
        finalized_on: form.finalized_on || null,
        concern_note: form.concern_note.trim() || null,
      };
      const allow = duplicates.length > 0;
      return row ? awpApi.update(row.id, input, allow) : awpApi.create(year, unit, parent, input, allow);
    },
    {
      onSuccess: () => {
        toast.success("Saved");
        onSaved();
      },
      onError: (e) => {
        const found = duplicatesOf(e);
        if (found.length) return setDuplicates(found);
        setErrors(e instanceof ApiError ? e : null);
        toast.error("Could not save", { description: getErrorMessage(e) });
      },
    },
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setErrors(null);
    void save.run();
  };

  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!save.pending}
      title={row ? `${row.wbs} ${row.name}` : "Add activity"}
      footer={
        <>
          {row && (
            <Button variant="ghost" onClick={() => setRemoving(true)} className="mr-auto">
              Delete
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="awp-activity" loading={save.pending} disabled={!row && !parent}>
            {duplicates.length ? "Save anyway" : "Save"}
          </Button>
        </>
      }
    >
      <form id="awp-activity" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        {duplicates.length > 0 && (
          <div className="sm:col-span-2" role="alert">
            <Callout tone="warning" title="This activity is already in the plan">
              <ul>
                {duplicates.map((d) => (
                  <li key={d.wbs}>
                    <span className="font-semibold">{d.wbs}</span> {d.name} · {UNITS[d.unit]}
                    {d.person && ` · ${d.person}`}
                  </li>
                ))}
              </ul>
              Press “Save anyway” only if it really is a different one.
            </Callout>
          </div>
        )}
        {!row && (
          <div className="sm:col-span-2">
            <Select
              label="Add under"
              hint="The number is given automatically."
              placeholder="Choose a heading"
              value={parent}
              onValueChange={(v) => {
                setDuplicates([]);
                setParent(v);
              }}
              error={err("parent")}
              options={[...headings.filter((h) => h.wbs.includes(".")).map((h) => ({ value: h.wbs, label: `${h.wbs} ${h.name}` })), { value: String(unit), label: "A new main activity" }]}
            />
          </div>
        )}
        <div className="sm:col-span-2">
          <Input id="awp-name" label={heading ? "Heading" : "Activity"} maxLength={500} value={form.name} onChange={(e) => set("name")(e.target.value)} error={err("name")} required />
        </div>
        {!heading && (
          <>
            <Select
              label="Person in charge"
              value={form.person_user_id || "typed"}
              onValueChange={(v) => set("person_user_id")(v === "typed" ? "" : v)}
              error={err("person_user_id")}
              options={[{ value: "typed", label: "Type a name (no account)" }, ...staff.map((p) => ({ value: String(p.id), label: p.unit === unit ? p.name : `${p.name} · ${(p.unit && UNITS[p.unit]) || "No team"}` }))]}
            />
            {form.person_user_id ? (
              <span className="hidden sm:block" />
            ) : (
              <Input id="awp-person" label="Name of the person" maxLength={150} value={form.person} onChange={(e) => set("person")(e.target.value)} error={err("person")} />
            )}
            <Input id="awp-expense" label="Expense" maxLength={100} value={form.expense} onChange={(e) => set("expense")(e.target.value)} error={err("expense")} />
            <Select label="Priority" value={form.priority} onValueChange={set("priority")} options={PRIORITIES.map((p) => ({ value: p, label: p }))} error={err("priority")} />
            <Select label="Status" value={form.status} onValueChange={set("status")} options={STATUSES.map((s) => ({ value: s.id, label: s.label }))} />
            <DateField label="Start date" error={err("start_date")}>
              <DatePicker label="Start date" value={form.start_date} onChange={set("start_date")} className="h-10 w-full justify-start rounded-lg" />
            </DateField>
            <Input id="awp-days" type="number" min={0} max={1500} label="Period (days)" required hint="Fill this or the end date." value={form.duration_days} onChange={(e) => set("duration_days")(e.target.value)} error={err("duration_days")} />
            <DateField label="End date (due)" error={undefined}>
              <DatePicker label="End date (due)" value={endDate} min={form.start_date || undefined} disabled={!form.start_date} onChange={setEndDate} placeholder={form.start_date ? "Pick a date" : "Start date first"} className="h-10 w-full justify-start rounded-lg" />
            </DateField>
            <DateField label="Finalize date" error={err("finalized_on")}>
              <DatePicker label="Finalize date" value={form.finalized_on} onChange={set("finalized_on")} className="h-10 w-full justify-start rounded-lg" />
            </DateField>
            <Input id="awp-note" label="Concern note" maxLength={1000} value={form.concern_note} onChange={(e) => set("concern_note")(e.target.value)} error={err("concern_note")} />
          </>
        )}
      </form>
      <ConfirmationDialog
        open={removing}
        onClose={() => setRemoving(false)}
        tone="danger"
        title="Delete this row?"
        description={`${row?.wbs} ${row?.name} is removed from the plan.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          try {
            await awpApi.remove(row!.id);
            toast.success("Deleted");
            onSaved();
          } catch (e) {
            toast.error("Could not delete", { description: getErrorMessage(e) });
          }
        }}
      />
    </Modal>
  );
}
