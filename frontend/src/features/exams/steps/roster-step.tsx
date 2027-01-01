"use client";

import { useState } from "react";
import { CalendarDays, ClipboardList, Clock, Download, Info, Moon, Printer, TriangleExclamationPoint, UserCheck, Users, UserX } from "@/components/icons";
import { Button, Card, ErrorState, Input, LoadingSpinner, SearchInput, useToast } from "@/components/ui";
import { downloadFile } from "@/features/students/api";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { examDownloads, examsApi, type ExamPeriodDetail, type RosterDay } from "../api";
import { RosterSheet } from "../roster-sheet";
import { formatDay, matches } from "../shared";
import { SignersEditor } from "../signers-editor";
import { Callout, CardHeading, DayTabs, StatCard } from "../ui";

/** Roster of Examination Graders: one page per exam day. */
export function RosterStep({ period }: { period: ExamPeriodDetail }) {
  const { can } = useAuth();
  const toast = useToast();
  const [dayId, setDayId] = useState<number | null>(period.days[0]?.id ?? null);
  const { data, loading, error, refetch } = useRequest((s) => examsApi.roster(period.id, dayId, s), [period.id, dayId]);
  const day = data?.days[0];
  const [q, setQ] = useState("");

  const excel = useAsyncAction(() => downloadFile(examDownloads.roster(period.id), { day_id: dayId ? String(dayId) : undefined }, "roster.xlsx"), {
    onError: (err) => toast.error("Export failed", { description: getErrorMessage(err) }),
  });

  return (
    <div className="flex flex-col gap-5">
      <Card
        className="exam-accent-top"
        title={<CardHeading icon={ClipboardList} tone="cyan">Roster of Examination Graders</CardHeading>}
        description="Filled from the schedule."
        actions={
          <div className="flex flex-wrap gap-2">
            {can("exam-periods.export") && (
              <Button size="sm" variant="outline" leftIcon={Download} onClick={() => void excel.run()} loading={excel.pending} loadingText="Exporting…">
                Excel
              </Button>
            )}
            <Button
              size="sm"
              leftIcon={Printer}
              onClick={() => window.open(`/exams/${period.id}/print?type=roster${dayId ? `&day_id=${dayId}` : ""}`, "_blank")}
            >
              Print / PDF
            </Button>
          </div>
        }
      >
        <SearchInput className="mb-3 sm:max-w-xs" placeholder="Search subject, lecturer or room…" onSearch={setQ} />
        <DayTabs
          days={period.days}
          value={dayId}
          onChange={setDayId}
          extra={{ label: "All days (for printing)", selected: dayId === null, onSelect: () => setDayId(null) }}
        />
      </Card>

      {/* On screen only: the printed roster and its Excel never include this. */}
      <AttendanceSummaryCard periodId={period.id} dayId={dayId} q={q} />

      {!!error && <ErrorState error={error} onRetry={refetch} />}
      {loading && !data && <LoadingSpinner label="Loading roster…" />}

      {data && (
        <SignersEditor
          signers={data.signers}
          labels={SIGNER_LABELS}
          description="Printed under each page. Empty blocks are hidden."
          editable={can("exam-periods.update")}
          save={(signers) => examsApi.saveRosterSigners(period.id, signers)}
          onSaved={refetch}
        />
      )}

      {data && dayId === null && (
        <Callout tone="info" icon={CalendarDays} title={`${data.days.length} day${data.days.length === 1 ? "" : "s"} with exams`}>
          Print / PDF puts each day on its own page; Excel puts each day on its own sheet.
        </Callout>
      )}

      {data && dayId !== null && day && (
        <>
          <LunarDateEditor periodId={period.id} day={day} editable={can("exam-periods.update")} onSaved={refetch} />
          {day.rows.some((r) => r.sheets === null) && (
            <Callout tone="warning" icon={TriangleExclamationPoint}>
              {day.rows.filter((r) => r.sheets === null).length} room(s) have no saved attendance yet, so their sheet count is blank. Record it on the
              Attendance step.
            </Callout>
          )}
          <div className="overflow-x-auto rounded-2xl border border-border bg-white p-3 shadow-md">
            <RosterSheet roster={data} day={{ ...day, rows: day.rows.filter((r) => matches(q, r.subject, r.lecturer, r.lecturer_code, r.room, r.time)) }} />
          </div>
          {q && (
            <p className="flex items-center gap-1.5 text-xs text-fg-muted">
              <Info className="size-3.5" aria-hidden="true" /> The search only narrows this view. Print / PDF and Excel still include every row.
            </p>
          )}
        </>
      )}
    </div>
  );
}

const SIGNER_LABELS = ["1st: approved by", "2nd: received by", "3rd: optional", "Right: prepared by"];

function LunarDateEditor({ periodId, day, editable, onSaved }: { periodId: number; day: RosterDay; editable: boolean; onSaved: () => void }) {
  const toast = useToast();
  const [text, setText] = useState(day.lunar_text);
  const [prevDay, setPrevDay] = useState(day.day_id);
  if (prevDay !== day.day_id) {
    setPrevDay(day.day_id);
    setText(day.lunar_text);
  }
  const save = useAsyncAction((value: string | null) => examsApi.saveLunarDate(periodId, day.day_id, value), {
    onSuccess: (r) => {
      setText(r.days[0]?.lunar_text ?? "");
      toast.success("Lunar date saved");
      onSaved();
    },
    onError: (err) => toast.error("Not saved", { description: getErrorMessage(err) }),
  });

  return (
    <Card
      title={<CardHeading icon={Moon} tone="orange">Khmer lunar date</CardHeading>}
      description={day.lunar_text_overridden ? "Corrected by hand. The calculated date is shown below." : "Calculated automatically. Correct it here if the official calendar differs."}
    >
      <div className="flex flex-wrap items-end gap-2">
        <Input label="Lunar date line" value={text} disabled={!editable} onChange={(e) => setText(e.target.value)} containerClassName="min-w-72 flex-1" />
        {editable && (
          <>
            <Button variant="outline" onClick={() => void save.run(text.trim() === day.lunar_text_calculated ? null : text.trim())} loading={save.pending} disabled={text === day.lunar_text}>
              Save
            </Button>
            {day.lunar_text_overridden && (
              <Button variant="ghost" onClick={() => void save.run(null)} disabled={save.pending}>
                Use calculated
              </Button>
            )}
          </>
        )}
      </div>
      {day.lunar_text_overridden && <p className="mt-2 text-xs text-fg-muted">Calculated: {day.lunar_text_calculated}</p>}
    </Card>
  );
}

/**
 * Total vs Present vs Absent for the chosen day (or all days), and who was absent. Shown on screen only,
 * never on the printed roster. Absent = marked Reject; Late = Delay (sat the exam).
 */
function AttendanceSummaryCard({ periodId, dayId, q }: { periodId: number; dayId: number | null; q: string }) {
  const { can } = useAuth();
  const toast = useToast();
  const { data, loading, error, refetch } = useRequest((s) => examsApi.attendanceSummary(periodId, dayId, s), [periodId, dayId]);
  const excel = useAsyncAction(
    () => downloadFile(examDownloads.attendanceSummary(periodId), { day_id: dayId ? String(dayId) : undefined }, "absent-students.xlsx"),
    { onError: (err) => toast.error("Export failed", { description: getErrorMessage(err) }) },
  );

  if (!data) {
    return <Card>{error ? <ErrorState compact error={error} onRetry={refetch} /> : loading && <LoadingSpinner label="Loading attendance…" />}</Card>;
  }

  const absent = data.absent_list.filter((a) => matches(q, a.student_code, a.full_name, a.subject, a.lecturer, a.room));

  return (
    <Card
      flush
      title={<CardHeading icon={UserCheck} tone="rose">Attendance overview</CardHeading>}
      description={`${dayId === null ? "All exam days" : "This day"} · counted per exam (a student with 2 subjects counts twice) · not printed`}
      actions={
        can("exam-periods.export") && (
          <Button
            size="sm"
            variant="outline"
            leftIcon={Download}
            onClick={() => void excel.run()}
            loading={excel.pending}
            loadingText="Exporting…"
            title="Its own file: a Summary sheet and an Absent students sheet"
          >
            Absent students Excel
          </Button>
        )
      }
    >
      <div className="grid grid-cols-2 gap-3 p-4 sm:gap-4 xl:grid-cols-4">
        <StatCard icon={Users} tone="blue" label="Total exams" value={data.total} hint={`${data.total_students} students`} />
        <StatCard icon={UserCheck} tone="green" label="Present" value={data.present} of={data.total} delay={60} />
        <StatCard icon={Clock} tone="orange" label="Late (Delay)" value={data.delay} of={data.total} delay={90} />
        <StatCard icon={UserX} tone="rose" label="Absent (Reject)" value={data.absent} of={data.total} delay={120} />
      </div>
      {data.not_recorded > 0 && (
        <div className="px-4 pb-4">
          <Callout tone="warning" icon={TriangleExclamationPoint}>
            {data.not_recorded} exam(s) are in rooms with no saved attendance yet, so they are not in Present, Late or Absent. Save them on the Attendance step.
          </Callout>
        </div>
      )}
      {data.by_subject.length > 0 && (
        <div className="overflow-x-auto border-t border-border">
          <table className="w-full min-w-[520px] text-sm sm:min-w-[640px] max-sm:[&_:is(td,th):first-child]:sticky max-sm:[&_:is(td,th):first-child]:left-0 max-sm:[&_:is(td,th):first-child]:max-w-36 max-sm:[&_:is(td,th):first-child]:bg-surface max-sm:[&_:is(td,th)]:px-3">
            <thead className="text-left text-xs text-fg-muted">
              <tr className="border-b border-border">
                <th className="px-4 py-2 font-medium">By subject</th>
                <th className="px-4 py-2 text-right font-medium">Total</th>
                <th className="px-4 py-2 text-right font-medium">Present</th>
                <th className="px-4 py-2 text-right font-medium">Late</th>
                <th className="px-4 py-2 text-right font-medium">Absent</th>
                <th className="px-4 py-2 text-right font-medium">Not saved</th>
              </tr>
            </thead>
            <tbody>
              {data.by_subject.filter((s) => matches(q, s.subject)).map((s) => (
                <tr key={s.subject} className="border-b border-border hover:bg-surface-hover">
                  <td className="px-4 py-2 font-medium">{s.subject}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{s.total}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-success-soft-fg">{s.present}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{s.delay}</td>
                  <td className={cn("px-4 py-2 text-right tabular-nums", s.absent > 0 && "font-semibold text-danger-soft-fg")}>{s.absent}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-fg-muted">{s.not_recorded || "—"}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-surface-muted font-semibold">
                <td className="px-4 py-2">All subjects</td>
                <td className="px-4 py-2 text-right tabular-nums">{data.total}</td>
                <td className="px-4 py-2 text-right tabular-nums">{data.present}</td>
                <td className="px-4 py-2 text-right tabular-nums">{data.delay}</td>
                <td className="px-4 py-2 text-right tabular-nums">{data.absent}</td>
                <td className="px-4 py-2 text-right tabular-nums">{data.not_recorded || "—"}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <div className="border-t border-border">
        <p className="flex items-center justify-between px-4 pt-3 text-sm font-semibold">
          <span>Absent students</span>
          <span className="text-xs font-normal text-fg-muted tabular-nums">
            {data.absent} exam{data.absent === 1 ? "" : "s"} · {data.absent_students} student{data.absent_students === 1 ? "" : "s"}
          </span>
        </p>
        {data.absent_list.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-fg-muted">Nobody was marked absent{data.not_recorded > 0 ? " in the saved rooms" : ""}.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="dt-stack w-full text-sm sm:min-w-[760px]">
              <thead className="text-left text-xs text-fg-muted">
                <tr className="border-b border-border">
                  <th data-plain className="px-4 py-2 font-medium">Student</th>
                  <th data-plain className="px-4 py-2 font-medium">Phone</th>
                  <th data-plain className="px-4 py-2 font-medium">Subject</th>
                  <th data-plain className="px-4 py-2 font-medium">Lecturer</th>
                  <th data-plain className="px-4 py-2 font-medium">Day &amp; time</th>
                  <th data-plain className="px-4 py-2 font-medium">Room · Seat</th>
                </tr>
              </thead>
              <tbody>
                {absent.map((a) => (
                  <tr key={a.assignment_id} className="border-b border-border last:border-0 hover:bg-surface-hover">
                    <td className="px-4 py-2">
                      <p className="font-medium">{a.full_name}</p>
                      <p className="text-xs text-fg-muted">
                        {a.student_code}
                        {a.batch && ` · Batch ${a.batch}`}
                        {a.major && ` · ${a.major}`}
                      </p>
                    </td>
                    <td data-label="Phone" className="px-4 py-2 tabular-nums">{a.phone ?? "—"}</td>
                    <td data-label="Subject" className="px-4 py-2">{a.subject}</td>
                    <td data-label="Lecturer" className="px-4 py-2">{a.lecturer ?? "—"}</td>
                    <td data-label="Day" className="px-4 py-2 whitespace-nowrap">
                      <div className="max-sm:text-right">
                        {formatDay(a.date)}
                        <span className="block text-xs text-fg-muted">{a.time}</span>
                      </div>
                    </td>
                    <td data-label="Room · Seat" className="px-4 py-2 tabular-nums">
                      {a.room} · {a.seat}
                    </td>
                  </tr>
                ))}
                {absent.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-fg-muted">No absent student matches &ldquo;{q}&rdquo;.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Card>
  );
}
