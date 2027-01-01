"use client";

import { useState } from "react";
import { Building, Clock, Download, UserCheck } from "@/components/icons";
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, LoadingSpinner, SearchInput, useToast } from "@/components/ui";
import { downloadFile } from "@/features/students/api";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { examDownloads, examsApi, type Attendance, type ExamPeriodDetail } from "../api";
import { formatDay, matches } from "../shared";
import { CardHeading, DayTabs, ProgressBar, ProgressRing, subjectTone, toneStyle } from "../ui";

const OPTIONS: { value: Attendance; label: string; on: string }[] = [
  { value: "present", label: "Present", on: "bg-success text-white shadow-[0_4px_12px_-4px_var(--success)]" },
  { value: "reject", label: "Reject", on: "bg-danger text-white shadow-[0_4px_12px_-4px_var(--danger)]" },
  { value: "delay", label: "Delay", on: "bg-info text-white shadow-[0_4px_12px_-4px_var(--info)]" },
];

/** Pick a room + time, then mark each student Present (default), Reject or Delay. */
export function AttendanceStep({ period, onChanged }: { period: ExamPeriodDetail; onChanged: () => void }) {
  const [dayId, setDayId] = useState<number | null>(period.days[0]?.id ?? null);
  const [sectionId, setSectionId] = useState<number | null>(null);
  const sections = useRequest((s) => examsApi.sections(period.id, dayId, s), [period.id, dayId]);
  const [q, setQ] = useState("");
  const shown = (sections.data ?? []).filter((s) => matches(q, s.subject, s.lecturer, s.room, s.time));
  const toast = useToast();
  const { can } = useAuth();
  const [version, setVersion] = useState(0);
  const total = sections.data?.length ?? 0;
  const pending = (sections.data ?? []).filter((s) => !s.attendance_saved_at).length;
  const excel = useAsyncAction(
    () => downloadFile(examDownloads.attendanceResults(period.id), { day_id: dayId ? String(dayId) : undefined }, "attendance-results.xlsx"),
    { onError: (err) => toast.error("Export failed", { description: getErrorMessage(err) }) },
  );
  const finalize = useAsyncAction(() => examsApi.finalizeAttendance(period.id, dayId), {
    onSuccess: (r) => {
      setVersion((v) => v + 1); // reload the open room so it shows as saved
      sections.refetch();
      onChanged(); // the stepper marks Print + Attendance done once every room is saved
      toast.success("Attendance finalized", { description: `${r.finalized} room${r.finalized === 1 ? "" : "s"} saved with everyone Present.` });
    },
    onError: (err) => toast.error("Not finalized", { description: getErrorMessage(err) }),
  });

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
      <Card
        title={<CardHeading icon={Building} tone="rose">Rooms</CardHeading>}
        description="Choose the exam day, then a room and time."
        actions={
          can("exam-periods.export") && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={Download}
              onClick={() => void excel.run()}
              loading={excel.pending}
              loadingText="Exporting…"
              disabled={total === 0}
              title="Present / Delay / Reject of every student on this day"
            >
              Excel
            </Button>
          )
        }
        className="xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:self-start xl:overflow-y-auto"
      >
        <DayTabs
          className="mb-3"
          days={period.days}
          value={dayId}
          onChange={(id) => {
            setDayId(id);
            setSectionId(null);
          }}
        />
        {total > 0 && (
          <div className="mb-3 rounded-2xl border border-border bg-surface-muted p-3">
            <p className="flex items-center justify-between text-sm font-medium tabular-nums">
              <span>Rooms saved</span>
              <span>
                {total - pending} <span className="text-fg-muted">/ {total}</span>
              </span>
            </p>
            <div className="my-2">
              <ProgressBar value={total - pending} max={total} tone="green" label="Rooms saved" />
            </div>
            <p className="mb-2 text-xs text-fg-muted">Save the rooms with Reject or Delay first. Finalize then saves every remaining room with everyone Present.</p>
            {can("exam-periods.update") && (
              <Button className="w-full" disabled={pending === 0} onClick={() => void finalize.run()} loading={finalize.pending} loadingText="Finalizing…">
                {pending === 0 ? "All rooms saved" : `Finalize (${pending} left)`}
              </Button>
            )}
          </div>
        )}
        <SearchInput className="mb-3" placeholder="Search subject, lecturer or room…" onSearch={setQ} />
        {!!sections.error && <ErrorState compact error={sections.error} onRetry={sections.refetch} />}
        {sections.loading && !sections.data && <LoadingSpinner label="Loading rooms…" />}
        {sections.data?.length === 0 && <p className="text-sm text-fg-muted">No exams on this day.</p>}
        {sections.data && sections.data.length > 0 && shown.length === 0 && <p className="text-sm text-fg-muted">No room matches &ldquo;{q}&rdquo;.</p>}
        <ul className="flex flex-col gap-2">
          {shown.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => setSectionId(s.id)}
                aria-current={s.id === sectionId}
                style={toneStyle(subjectTone(s.subject))}
                className="exam-tile flex w-full flex-col gap-1 rounded-xl border-l-4 border-l-(--tone) px-3 py-2.5 text-left"
              >
                <span className="flex items-center justify-between gap-2 text-sm font-semibold">
                  {s.subject}
                  {s.attendance_saved_at ? <Badge tone="success" dot>Saved</Badge> : <Badge tone="warning" dot>Not recorded</Badge>}
                </span>
                <span className="flex flex-wrap items-center gap-x-2 text-xs text-fg-muted">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3" aria-hidden="true" />
                    {s.time}
                  </span>
                  <span className="font-medium text-fg">Room {s.room}</span>
                  <span>{s.lecturer ?? "No lecturer"}</span>
                  <span>· {s.students} students</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Card>

      {sectionId ? (
        <AttendanceSheet
          key={`${sectionId}-${version}`}
          periodId={period.id}
          sectionId={sectionId}
          onSaved={() => {
            sections.refetch();
            onChanged();
          }}
        />
      ) : (
        <Card className="border-dashed">
          <EmptyState icon={UserCheck} title="Choose a room" description="Everyone starts as Present. Change only the students marked Reject or Delay." />
        </Card>
      )}
    </div>
  );
}

function AttendanceSheet({ periodId, sectionId, onSaved }: { periodId: number; sectionId: number; onSaved: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const { data, loading, error, refetch } = useRequest((s) => examsApi.attendance(periodId, sectionId, s), sectionId);
  const [changes, setChanges] = useState<Record<number, Attendance>>({});
  const [q, setQ] = useState("");
  const editable = can("exam-periods.update");

  const value = (id: number, saved: Attendance) => changes[id] ?? saved;
  const counts = { present: 0, reject: 0, delay: 0 };
  for (const s of data?.students ?? []) counts[value(s.assignment_id, s.attendance)]++;

  const save = useAsyncAction(
    () => examsApi.saveAttendance(periodId, sectionId, Object.fromEntries((data?.students ?? []).map((s) => [s.assignment_id, value(s.assignment_id, s.attendance)]))),
    {
      onSuccess: () => {
        setChanges({});
        refetch();
        onSaved();
        toast.success("Attendance saved");
      },
      onError: (err) => toast.error("Not saved", { description: getErrorMessage(err) }),
    },
  );

  if (!data) {
    return <Card>{error ? <ErrorState error={error} onRetry={refetch} /> : loading && <LoadingSpinner label="Loading students…" />}</Card>;
  }

  return (
    <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_240px]">
      <Card
        flush
        className="exam-accent-top order-2 2xl:order-1"
        title={<CardHeading icon={UserCheck} tone={subjectTone(data.section.subject)}>{data.section.subject}</CardHeading>}
        description={`${data.section.lecturer ?? "No lecturer"} · Room ${data.section.room} · ${data.section.time} · ${formatDay(data.section.date)}`}
      >
        <div className="border-b border-border p-3">
          <SearchInput className="sm:max-w-xs" placeholder="Search student ID or name…" onSearch={setQ} />
        </div>
        <div className="overflow-x-auto">
          <table className="dt-stack w-full text-sm sm:min-w-[560px]">
            <thead className="text-left text-xs text-fg-muted">
              <tr className="border-b border-border">
                <th data-plain className="px-4 py-2 font-medium">Seat</th>
                <th data-plain className="px-4 py-2 font-medium">Student</th>
                <th data-plain className="px-4 py-2 font-medium">Attendance</th>
              </tr>
            </thead>
            <tbody>
              {data.students.filter((s) => matches(q, s.student_code, s.full_name, s.batch, s.seat)).map((s) => {
                const current = value(s.assignment_id, s.attendance);
                return (
                  <tr
                    key={s.assignment_id}
                    className={cn(
                      "border-b border-border transition-colors last:border-0 hover:bg-surface-hover",
                      current === "reject" && "bg-danger-soft/40",
                      current === "delay" && "bg-info-soft/40",
                    )}
                  >
                    <td className="px-4 py-2 max-sm:absolute max-sm:top-3.5 max-sm:right-3.5">
                      <span className="grid size-8 place-items-center rounded-lg bg-surface-active text-sm font-bold tabular-nums">{s.seat}</span>
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={s.full_name} size="sm" colorful />
                        <div className="min-w-0">
                          <p className="font-medium">{s.full_name}</p>
                          <p className="text-xs text-fg-muted">
                            {s.student_code}
                            {s.batch && ` · Batch ${s.batch}`}
                            {s.added_after_lock && " · added after lock"}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-2">
                      <div role="group" aria-label={`Attendance for ${s.full_name}`} className="inline-flex gap-0.5 max-sm:flex max-sm:[&>button]:flex-1 max-sm:[&>button]:min-h-10 rounded-lg border border-border bg-surface-muted p-0.5">
                        {OPTIONS.map((o) => (
                          <button
                            key={o.value}
                            type="button"
                            aria-pressed={current === o.value}
                            disabled={!editable}
                            onClick={() => setChanges((c) => ({ ...c, [s.assignment_id]: o.value }))}
                            className={cn(
                              "min-h-9 rounded-md px-3 text-xs transition-colors disabled:cursor-not-allowed",
                              current === o.value ? `${o.on} font-semibold` : "text-fg-muted hover:bg-surface-hover",
                            )}
                          >
                            {o.label}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="This room" className="order-1 2xl:sticky 2xl:top-4 2xl:order-2 2xl:self-start">
        <div className="mb-4 flex justify-center">
          <ProgressRing value={counts.present + counts.delay} max={data.students.length} label={counts.present + counts.delay} sublabel={`of ${data.students.length} sheets`} />
        </div>
        <dl className="grid grid-cols-3 gap-2 text-center text-sm">
          <div className="rounded-xl bg-success-soft px-2 py-2 text-success-soft-fg">
            <dd className="text-xl font-bold tabular-nums">{counts.present}</dd>
            <dt className="text-[11px]">Present</dt>
          </div>
          <div className="rounded-xl bg-info-soft px-2 py-2 text-info-soft-fg">
            <dd className="text-xl font-bold tabular-nums">{counts.delay}</dd>
            <dt className="text-[11px]">Delay</dt>
          </div>
          <div className="rounded-xl bg-danger-soft px-2 py-2 text-danger-soft-fg">
            <dd className="text-xl font-bold tabular-nums">{counts.reject}</dd>
            <dt className="text-[11px]">Reject</dt>
          </div>
        </dl>
        <div className="my-3 h-px bg-border" />
        <p className="text-[13px] text-fg-muted">ចំនួនសន្លឹកកិច្ចការ on the roster</p>
        <p className="exam-gradient-text text-3xl font-bold tabular-nums">{counts.present + counts.delay}</p>
        {editable && (
          <Button className="mt-3 w-full" onClick={() => void save.run()} loading={save.pending} loadingText="Saving…">
            Save attendance
          </Button>
        )}
        <p className="mt-2 text-xs text-fg-muted">
          {data.saved_at ? "Saved. You can change and save again." : "Not saved yet: the roster shows no sheet count for this room until you save."}
        </p>
      </Card>
    </div>
  );
}
