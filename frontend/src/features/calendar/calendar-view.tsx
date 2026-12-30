"use client";

import { useState, type FormEvent } from "react";
import { CalendarCheck, CalendarDays, Download, Plus, Printer, Search, Upload, Users } from "@/components/icons";
import { SharePublicLink } from "@/components/public";
import { Button, ConfirmationDialog, EmptyState, ErrorState, Input, Modal, PageHeader, PageSkeleton, Select, Tabs, useToast } from "@/components/ui";
import { AttendancePage } from "@/features/attendance/shell";
import { Callout } from "@/features/exams/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { calendarApi, EVENT_KINDS, type AcademicEvent, type Calendar, type EventInput, type EventKind, type Holiday } from "./api";
import { BatchList } from "./batch-list";
import { BatchView } from "./batch-view";
import { DayModal } from "./day-modal";
import { groupText, holidayEvent, KIND_PRIORITY, KINDS, studentsSee, todayIso } from "./events";
import { HolidayModal } from "./holiday-modal";
import { ImportModal } from "./import-modal";
import { MonthView } from "./month-view";
import { PrintSheet } from "./print-sheet";
import { YearView } from "./year-view";

type View = "month" | "batch" | "year";

export function CalendarView() {
  const toast = useToast();
  const { can, user } = useAuth();
  // A lecturer gets only the batches they teach (the server filters), shown batch by batch first.
  const lecturer = !!user?.is_lecturer;
  const office = can("attendance.create");
  const request = useRequest((signal) => calendarApi.all(signal), "academic-calendar");
  const today = todayIso();
  const [view, setView] = useState<View>(lecturer ? "batch" : "month");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [day, setDay] = useState(today);
  const [opened, setOpened] = useState<string | null>(null); // the day shown large
  const [search, setSearch] = useState("");
  const [batch, setBatch] = useState(0); // 0 = every batch
  const [kind, setKind] = useState<EventKind | "">("");
  const [editing, setEditing] = useState<AcademicEvent | "new" | null>(null);
  const [deleting, setDeleting] = useState<AcademicEvent | null>(null);
  const [holiday, setHoliday] = useState<Holiday | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const download = useAsyncAction(() => calendarApi.export(batch || undefined), {
    onError: (e) => toast.error("Could not export", { description: getErrorMessage(e) }),
  });

  if (request.error && !request.data) return <AttendancePage><ErrorState error={request.error} onRetry={request.refetch} /></AttendancePage>;
  if (!request.data) return <PageSkeleton />;

  const { data: all, batches, holidays } = request.data;
  const codes = new Map(batches.map((b) => [b.id, b.code]));
  const used = batches.filter((b) => all.some((e) => e.batch_id === b.id));
  // Typing "22" or "b22" finds B22.
  const matching = used.filter((b) => (batch ? b.id === batch : b.code.toLowerCase().includes(search.trim().toLowerCase())));
  const ids = new Set(matching.map((b) => b.id));
  const ofBatches = all.filter((e) => ids.has(e.batch_id));
  // Holidays stay whichever batch is chosen.
  const everything = [...ofBatches, ...holidays.map(holidayEvent)].sort((a, b) => a.date.localeCompare(b.date));
  // Picked with a chip, or a search that finds only one.
  const single = matching.length === 1 && (batch || search.trim()) ? matching[0] : null;
  const events = everything.filter((e) => !kind || e.kind === kind);
  const label = (e: AcademicEvent) => (e.kind === "holiday" ? "Holiday" : groupText(e, codes.get(e.batch_id) ?? "?"));
  // The sheet's own words, without the batch and semester that label() already shows.
  const what = (e: AcademicEvent) => e.kind === "holiday" ? `${e.title} · ${e.name_km}` : e.title.replace(/^B\s*\d+\s*(Y\s*\d\s*S\s*\d)?\s*(\(\d\))?\s*/i, "") || e.title;
  const shown = { events, today, label, what };
  const edit = (e: AcademicEvent) => (e.kind === "holiday" ? setHoliday(holidays.find((h) => h.id === -e.id) ?? null) : setEditing(e));
  const chip = (on: boolean) => cn("min-h-9 shrink-0 rounded-full border px-3 text-sm font-semibold backdrop-blur transition", on ? "border-primary bg-primary text-primary-fg shadow-md" : "border-white/70 bg-surface/60 hover:bg-surface dark:border-white/10");

  return (
    <AttendancePage>
      <PageHeader
        title="Academic Calendar"
        description={lecturer ? "Term, make-up classes, public holidays and result announcements of the batches you teach." : "Every date of every batch. Classes take their term and make-up weeks from here."}
        actions={
          <>
            <SharePublicLink path="/my-calendar" copyLabel="Copy student link" copyOnly />
            <Button variant="outline" leftIcon={Download} loading={download.pending} onClick={() => void download.run()}>Export Excel</Button>
            <Button variant="outline" leftIcon={Printer} onClick={() => window.print()}>Print</Button>
            {office && (
              <>
                <Button variant="outline" leftIcon={Upload} onClick={() => setImporting(true)}>Import</Button>
                <Button variant="outline" leftIcon={Plus} onClick={() => setHoliday("new")}>Add holiday</Button>
                <Button leftIcon={Plus} onClick={() => setEditing("new")}>Add date</Button>
              </>
            )}
          </>
        }
      />

      <div className="mb-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <Tabs
            variant="segmented"
            label="View"
            value={view}
            onChange={setView}
            items={[{ value: "month", label: "Month", icon: CalendarDays }, { value: "batch", label: "Batch", icon: Users }, { value: "year", label: "Year", icon: CalendarCheck }]}
          />
          <Input
            id="batch-search"
            aria-label="Search batch"
            placeholder="Search batch, e.g. B22"
            leftIcon={Search}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setBatch(0);
            }}
            containerClassName="w-full sm:w-64"
          />
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Batch">
          <button type="button" aria-pressed={!batch && !search} className={chip(!batch && !search)} onClick={() => { setBatch(0); setSearch(""); }}>{lecturer ? "All my batches" : "All batches"}</button>
          {used.map((b) => (
            <button key={b.id} type="button" aria-pressed={batch === b.id} className={chip(batch === b.id)} onClick={() => { setBatch(batch === b.id ? 0 : b.id); setSearch(""); if (batch !== b.id) setView("batch"); }}>{b.code}</button>
          ))}
        </div>
        {(view !== "batch" || single) && (
          <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Colours: tap one to show only that kind">
            {KIND_PRIORITY.filter((k) => everything.some((e) => e.kind === k)).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => setKind(kind === k ? "" : k)}
                className={cn("inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold", KINDS[k].className, kind === k && "ring-2 ring-primary", kind && kind !== k && "opacity-45")}
              >
                <span className={cn("size-2 rounded-full", KINDS[k].dot)} />
                {KINDS[k].en}
              </button>
            ))}
          </div>
        )}
      </div>

      {all.length === 0 && (
        <div className="mb-4">
          <EmptyState icon={CalendarDays} title={lecturer ? "No dates yet" : "The calendar is empty"} description={lecturer ? "No dates yet for the batches and semesters you teach." : office ? "Import the registrar's sheet (Subject, Start Date) to fill it, or add dates one by one." : "The Registrar's Office has not added dates yet."} />
        </div>
      )}

      {view === "month" && (
        <MonthView events={events} today={today} label={label} month={month} day={day} onMonth={setMonth} onDay={(date) => { setDay(date); setOpened(date); }} />
      )}
      {view === "batch" && single && (
        <BatchList
          key={single.id}
          code={single.code}
          events={ofBatches}
          holidays={holidays}
          kind={kind}
          today={today}
          onOpen={(date) => { setDay(date); setOpened(date); }}
          onCalendar={() => {
            const date = ofBatches.map((e) => e.date).sort().find((d) => d >= today) ?? today;
            setMonth(date.slice(0, 7));
            setDay(date);
            setView("month");
          }}
        />
      )}
      {view === "batch" && !single && <BatchView events={ofBatches} holidays={holidays} today={today} batches={matching} detailed={lecturer} />}
      {view === "year" && (
        <YearView
          {...shown}
          year={year}
          onYear={setYear}
          onOpen={(date) => { setDay(date); setOpened(date); }}
        />
      )}

      {opened && (
        <DayModal
          date={opened}
          today={today}
          events={events}
          all={ofBatches}
          label={label}
          batchCode={(id) => codes.get(id) ?? "?"}
          onClose={() => setOpened(null)}
          onAdd={office ? () => { setOpened(null); setEditing("new"); } : undefined}
          onEdit={office ? (e) => { setOpened(null); edit(e); } : undefined}
          onDelete={office ? (e) => { setOpened(null); setDeleting(e); } : undefined}
        />
      )}

      <PrintSheet events={events} label={label} what={what} title={batch ? (codes.get(batch) ?? "") : search ? `Batch "${search}"` : lecturer ? "My batches" : "All batches"} />

      {editing && (
        <EventModal
          value={editing === "new" ? null : editing}
          date={day}
          batches={batches}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            request.refetch();
          }}
        />
      )}
      {holiday && (
        <HolidayModal
          value={holiday === "new" ? null : holiday}
          date={day}
          onClose={() => setHoliday(null)}
          onSaved={() => {
            setHoliday(null);
            request.refetch();
          }}
        />
      )}
      {importing && <ImportModal onClose={() => setImporting(false)} onImported={request.refetch} />}
      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        tone="danger"
        title="Remove this date?"
        description={deleting?.kind === "term" || deleting?.kind === "makeup" ? "It is part of a semester's dates. Classes keep the dates they have now." : deleting?.title}
        confirmLabel="Remove"
        onConfirm={async () => {
          if (!deleting) return;
          await (deleting.kind === "holiday" ? calendarApi.removeHoliday(-deleting.id) : calendarApi.remove(deleting.id));
          request.refetch();
        }}
      />
    </AttendancePage>
  );
}

function EventModal({ value, date, batches, onClose, onSaved }: { value: AcademicEvent | null; date: string; batches: Calendar["batches"]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState<EventInput>(
    () => value ?? { batch_id: batches[0]?.id ?? 0, year_level: 1, semester: 1, study: "", intake: 0, kind: "other", phase: "", sitting: 0, title: "", date },
  );
  const set = <K extends keyof EventInput>(key: K, v: EventInput[K]) => setForm((f) => ({ ...f, [key]: v }));
  const save = useAsyncAction(() => (value ? calendarApi.update(value.id, form) : calendarApi.add(form)), {
    onSuccess: () => {
      toast.success("Date saved");
      onSaved();
    },
  });
  const numbers = (from: number, to: number, text: (n: number) => string) => Array.from({ length: to - from + 1 }, (_, i) => ({ value: String(from + i), label: text(from + i) }));
  const pick = (key: "year_level" | "semester" | "intake" | "sitting" | "batch_id") => (v: string) => set(key, Number(v));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.run();
  };

  return (
    <Modal
      open
      size="lg"
      title={value ? "Edit date" : "Add date"}
      onClose={onClose}
      dismissible={!save.pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.pending}>Cancel</Button>
          <Button type="submit" form="event-form" loading={save.pending} disabled={!form.batch_id || !form.title.trim()}>Save</Button>
        </>
      }
    >
      <form id="event-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        {!!save.error && <div className="sm:col-span-2"><Callout tone="danger">{getErrorMessage(save.error)}</Callout></div>}
        <Input id="event-title" required label="Name" maxLength={200} value={form.title} onChange={(e) => set("title", e.target.value)} containerClassName="sm:col-span-2" />
        <Input id="event-date" type="date" required label="Date" value={form.date} onChange={(e) => set("date", e.target.value)} />
        <Select label="Batch" value={String(form.batch_id)} onValueChange={pick("batch_id")} options={batches.map((b) => ({ value: String(b.id), label: b.code }))} />
        <Select label="Year" value={String(form.year_level)} onValueChange={pick("year_level")} options={numbers(0, 6, (n) => (n ? `Year ${n}` : "Before year 1"))} />
        <Select label="Semester" value={String(form.semester)} onValueChange={pick("semester")} options={numbers(0, 2, (n) => (n ? `Semester ${n}` : "—"))} />
        <Select label="Kind" value={form.kind} onValueChange={(v) => set("kind", v as EventInput["kind"])} options={EVENT_KINDS.map((k) => ({ value: k, label: KINDS[k].en }))} />
        <Select label="Start or end" value={form.phase || "one"} onValueChange={(v) => set("phase", (v === "one" ? "" : v) as EventInput["phase"])} options={[{ value: "one", label: "Single day" }, { value: "start", label: "Start" }, { value: "end", label: "End" }]} />
        <Select label="Students" value={form.study || "all"} onValueChange={(v) => set("study", (v === "all" ? "" : v) as EventInput["study"])} options={[{ value: "all", label: "All students" }, { value: "weekday", label: "Weekday (WD)" }, { value: "weekend", label: "Weekend (WK)" }]} />
        <Select label="Intake" value={String(form.intake)} onValueChange={pick("intake")} options={numbers(0, 4, (n) => (n ? `Intake ${n}` : "Only one intake"))} />
        <Select label="Supplementary exam" value={String(form.sitting)} onValueChange={pick("sitting")} options={numbers(0, 2, (n) => (n ? `Supplementary ${n}` : "—"))} />
        <p className="text-sm text-fg-muted sm:col-span-2">{studentsSee(form) ? "Students of this batch will see this date." : "Staff only: students do not see this date."}</p>
      </form>
    </Modal>
  );
}
