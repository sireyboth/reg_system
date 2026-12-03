"use client";

import { useState } from "react";
import { CircleCheck } from "@/components/icons";
import { Badge, Button, Card, EmptyState, ErrorState, LoadingSpinner, SearchInput, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { examsApi, type Attendance, type ExamPeriodDetail } from "../api";
import { formatDay, matches } from "../shared";

const OPTIONS: { value: Attendance; label: string; on: string }[] = [
  { value: "present", label: "Present", on: "bg-success-soft text-success-soft-fg" },
  { value: "reject", label: "Reject", on: "bg-danger-soft text-danger-soft-fg" },
  { value: "delay", label: "Delay", on: "bg-info-soft text-info-soft-fg" },
];

/** Pick a room + time, then mark each student Present (default), Reject or Delay. */
export function AttendanceStep({ period }: { period: ExamPeriodDetail }) {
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
  const finalize = useAsyncAction(() => examsApi.finalizeAttendance(period.id, dayId), {
    onSuccess: (r) => {
      setVersion((v) => v + 1); // reload the open room so it shows as saved
      sections.refetch();
      toast.success("Attendance finalized", { description: `${r.finalized} room${r.finalized === 1 ? "" : "s"} saved with everyone Present.` });
    },
    onError: (err) => toast.error("Not finalized", { description: getErrorMessage(err) }),
  });

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
      <Card
        title="Rooms"
        description="Choose the exam day, then a room and time."
        className="xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:self-start xl:overflow-y-auto"
      >
        <div className="mb-3 flex flex-wrap gap-1" role="tablist" aria-label="Exam day">
          {period.days.map((d) => (
            <button
              key={d.id}
              type="button"
              role="tab"
              aria-selected={d.id === dayId}
              onClick={() => {
                setDayId(d.id);
                setSectionId(null);
              }}
              className={cn("min-h-9 rounded-lg px-3 text-sm", d.id === dayId ? "bg-surface-active font-semibold" : "text-fg-muted hover:bg-surface-hover")}
            >
              {formatDay(d.date)}
            </button>
          ))}
        </div>
        {total > 0 && (
          <div className="mb-3 rounded-lg border border-border p-3">
            <p className="text-sm font-medium tabular-nums">{total - pending} of {total} rooms saved</p>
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
                className={cn(
                  "flex w-full flex-col gap-1 rounded-lg border px-3 py-2.5 text-left transition-colors",
                  s.id === sectionId ? "border-transparent bg-surface-active" : "border-border hover:bg-surface-hover",
                )}
              >
                <span className="flex items-center justify-between gap-2 text-sm font-medium">
                  {s.subject}
                  {s.attendance_saved_at ? <Badge tone="success">Saved</Badge> : <Badge>Not recorded</Badge>}
                </span>
                <span className="text-xs text-fg-muted">
                  {s.time} · Room {s.room} · {s.lecturer ?? "No lecturer"} · {s.students} students
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Card>

      {sectionId ? (
        <AttendanceSheet key={`${sectionId}-${version}`}periodId={period.id} sectionId={sectionId} onSaved={sections.refetch} />
      ) : (
        <Card>
          <EmptyState icon={CircleCheck} title="Choose a room" description="Everyone starts as Present. Change only the students marked Reject or Delay." />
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
      <Card flush className="order-2 2xl:order-1" title={data.section.subject} description={`${data.section.lecturer ?? "No lecturer"} · Room ${data.section.room} · ${data.section.time} · ${formatDay(data.section.date)}`}>
        <div className="border-b border-border p-3">
          <SearchInput className="sm:max-w-xs" placeholder="Search student ID or name…" onSearch={setQ} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs text-fg-muted">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">Seat</th>
                <th className="px-4 py-2 font-medium">Student</th>
                <th className="px-4 py-2 font-medium">Attendance</th>
              </tr>
            </thead>
            <tbody>
              {data.students.filter((s) => matches(q, s.student_code, s.full_name, s.batch, s.seat)).map((s) => {
                const current = value(s.assignment_id, s.attendance);
                return (
                  <tr key={s.assignment_id} className="border-b border-border last:border-0">
                    <td className="px-4 py-2 font-semibold tabular-nums">{s.seat}</td>
                    <td className="px-4 py-2">
                      <p>{s.full_name}</p>
                      <p className="text-xs text-fg-muted">
                        {s.student_code}
                        {s.batch && ` · Batch ${s.batch}`}
                        {s.added_after_lock && " · added after lock"}
                      </p>
                    </td>
                    <td className="px-4 py-2">
                      <div role="group" aria-label={`Attendance for ${s.full_name}`} className="inline-flex gap-0.5 rounded-lg border border-border bg-surface-muted p-0.5">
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
        <dl className="flex flex-col gap-2 text-sm">
          <div className="flex justify-between"><dt className="text-fg-muted">Scheduled</dt><dd className="tabular-nums">{data.students.length}</dd></div>
          <div className="flex justify-between"><dt className="text-fg-muted">Present</dt><dd className="tabular-nums text-success">{counts.present}</dd></div>
          <div className="flex justify-between"><dt className="text-fg-muted">Delay</dt><dd className="tabular-nums text-info">{counts.delay}</dd></div>
          <div className="flex justify-between"><dt className="text-fg-muted">Reject</dt><dd className="tabular-nums text-danger">{counts.reject}</dd></div>
        </dl>
        <div className="my-3 h-px bg-border" />
        <p className="text-[13px] text-fg-muted">ចំនួនសន្លឹកកិច្ចការ on the roster</p>
        <p className="text-3xl font-bold tabular-nums">{counts.present + counts.delay}</p>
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
