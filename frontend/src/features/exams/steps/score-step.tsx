"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { Building, Clock, Download, PenLine, UserX } from "@/components/icons";
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, Input, LoadingSpinner, SearchInput, useToast } from "@/components/ui";
import { downloadFile } from "@/features/students/api";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { examDownloads, examsApi, type ExamPeriodDetail, type SectionScores, type SectionSummary } from "../api";
import { formatDay, matches } from "../shared";
import { Callout, CardHeading, DayTabs, ProgressBar, ProgressRing, subjectTone, toneStyle } from "../ui";

/**
 * Step 07: enter each student's score per room. Only paid students are listed (the server only seats paid
 * subjects and filters again). A student marked Reject in Attendance was absent: their row is locked and the
 * server refuses a score for them, so a room can only be scored after its attendance is saved.
 */
export function ScoreStep({ period, onChanged }: { period: ExamPeriodDetail; onChanged: () => void }) {
  const [dayId, setDayId] = useState<number | null>(period.days[0]?.id ?? null);
  const [sectionId, setSectionId] = useState<number | null>(null);
  const sections = useRequest((s) => examsApi.sections(period.id, dayId, s), [period.id, dayId]);
  const [q, setQ] = useState("");
  // The open sheet reports whether it has typed scores that are not saved, so switching rooms can warn first.
  const dirty = useRef(false);
  const shown = (sections.data ?? []).filter((s) => matches(q, s.subject, s.lecturer, s.room, s.time));
  const total = sections.data?.length ?? 0;
  const saved = (sections.data ?? []).filter((s) => s.scores_saved_at).length;

  const { can } = useAuth();
  const toast = useToast();
  const excel = useAsyncAction(
    () => downloadFile(examDownloads.scoreResults(period.id), { day_id: dayId ? String(dayId) : undefined }, "score-results.xlsx"),
    { onError: (err) => toast.error("Export failed", { description: getErrorMessage(err) }) },
  );

  const leaveSheet = () => !dirty.current || window.confirm("Scores you typed in this room are not saved. Leave without saving?");

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
      <Card
        title={<CardHeading icon={Building} tone="indigo">Rooms</CardHeading>}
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
              title="Scores of every paid student on this day; absent students are marked Absent"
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
            if (!leaveSheet()) return;
            dirty.current = false;
            setDayId(id);
            setSectionId(null);
          }}
        />
        {total > 0 && (
          <div className="mb-3 rounded-2xl border border-border bg-surface-muted p-3">
            <p className="flex items-center justify-between text-sm font-medium tabular-nums">
              <span>Rooms with scores saved</span>
              <span>
                {saved} <span className="text-fg-muted">/ {total}</span>
              </span>
            </p>
            <div className="mt-2">
              <ProgressBar value={saved} max={total} tone="indigo" label="Rooms with scores saved" />
            </div>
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
                onClick={() => {
                  if (s.id === sectionId || !leaveSheet()) return;
                  dirty.current = false;
                  setSectionId(s.id);
                }}
                aria-current={s.id === sectionId}
                style={toneStyle(subjectTone(s.subject))}
                className="exam-tile flex w-full flex-col gap-1 rounded-xl border-l-4 border-l-(--tone) px-3 py-2.5 text-left"
              >
                <span className="flex items-center justify-between gap-2 text-sm font-semibold">
                  {s.subject}
                  <RoomBadge section={s} />
                </span>
                <span className="flex flex-wrap items-center gap-x-2 text-xs text-fg-muted">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3" aria-hidden="true" />
                    {s.time}
                  </span>
                  <span className="font-medium text-fg">Room {s.room}</span>
                  <span>{s.lecturer ?? "No lecturer"}</span>
                  {s.attendance_saved_at && (
                    <span className="tabular-nums">
                      · {s.scored}/{s.scorable} scored
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Card>

      {sectionId ? (
        <ScoreSheet
          key={sectionId}
          periodId={period.id}
          sectionId={sectionId}
          onDirtyChange={(d) => (dirty.current = d)}
          onSaved={() => {
            sections.refetch();
            onChanged(); // the stepper marks Scores done once every room is saved
          }}
        />
      ) : (
        <Card className="border-dashed">
          <EmptyState
            icon={PenLine}
            title="Choose a room"
            description="Paid students only. Absent students get no score."
          />
        </Card>
      )}
    </div>
  );
}

function RoomBadge({ section }: { section: SectionSummary }) {
  if (!section.attendance_saved_at) return <Badge tone="neutral" dot>Attendance first</Badge>;
  if (section.scorable > 0 && section.scored === section.scorable) return <Badge tone="success" dot>Done</Badge>;
  if (section.scores_saved_at) return <Badge tone="warning" dot>In progress</Badge>;
  return <Badge tone="warning" dot>Not started</Badge>;
}

/** Text typed in a score box: "" = no score. */
type Draft = Record<number, string>;

/** "" -> null, "87.5" -> 87.5, anything else -> an error message. */
function parseScore(text: string, max: number): { value: number | null; error?: string } {
  const t = text.trim();
  if (t === "") return { value: null };
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return { value: null, error: "Numbers only, up to 2 decimals" };
  const n = Number(t);
  if (n > max) return { value: null, error: `Out of ${max}` };
  return { value: n };
}

function ScoreSheet({
  periodId,
  sectionId,
  onSaved,
  onDirtyChange,
}: {
  periodId: number;
  sectionId: number;
  onSaved: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { can } = useAuth();
  const toast = useToast();
  const { data, loading, error, refetch } = useRequest((s) => examsApi.scores(periodId, sectionId, s), sectionId);
  const [draft, setDraft] = useState<Draft>({});
  const [q, setQ] = useState("");
  const editable = can("exam-periods.update");

  const setDraftAndReport = (next: Draft) => {
    setDraft(next);
    onDirtyChange(Object.keys(next).length > 0);
  };

  const save = useAsyncAction(
    (sheet: SectionScores) => {
      // Send only the changed boxes of students who may be scored.
      const scores: Record<number, number | null> = {};
      for (const s of sheet.students) {
        if (s.can_score && s.assignment_id in draft) scores[s.assignment_id] = parseScore(draft[s.assignment_id], sheet.max_score).value;
      }
      return examsApi.saveScores(periodId, sectionId, scores);
    },
    {
      onSuccess: () => {
        setDraftAndReport({});
        refetch();
        onSaved();
        toast.success("Scores saved");
      },
      onError: (err) => toast.error("Not saved", { description: getErrorMessage(err) }),
    },
  );

  if (!data) {
    return <Card>{error ? <ErrorState error={error} onRetry={refetch} /> : loading && <LoadingSpinner label="Loading students…" />}</Card>;
  }

  const attendanceSaved = data.attendance_saved_at !== null;
  const text = (id: number, saved: number | null) => draft[id] ?? (saved === null ? "" : String(saved));
  const scorable = data.students.filter((s) => s.can_score);
  const absent = data.students.length - scorable.length;
  const parsed = scorable.map((s) => ({ s, ...parseScore(text(s.assignment_id, s.score), data.max_score) }));
  const filled = parsed.filter((p) => p.value !== null);
  const invalid = parsed.some((p) => p.error);
  const average = filled.length ? filled.reduce((sum, p) => sum + (p.value ?? 0), 0) / filled.length : null;
  const serverError = (id: number) => (save.error instanceof ApiError ? save.error.fieldError(`scores.${id}`) : undefined);
  const canEdit = editable && attendanceSaved;

  // Enter moves to the next score box, so a whole room can be typed from the paper list without the mouse.
  const nextOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const boxes = [...document.querySelectorAll<HTMLInputElement>("input[data-score-box]")];
    boxes[boxes.indexOf(e.currentTarget) + 1]?.focus();
  };

  return (
    <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_240px]">
      <Card
        flush
        className="exam-accent-top order-2 2xl:order-1"
        title={<CardHeading icon={PenLine} tone={subjectTone(data.section.subject)}>{data.section.subject}</CardHeading>}
        description={`${data.section.lecturer ?? "No lecturer"} · Room ${data.section.room} · ${data.section.time} · ${formatDay(data.section.date)}`}
      >
        {!attendanceSaved && (
          <div className="border-b border-border p-3">
            <Callout tone="warning" title="Save this room's attendance first">
              Scores open once the Attendance step is saved for this room (or Finalize is used), so absent students are known.
            </Callout>
          </div>
        )}
        <div className="border-b border-border p-3">
          <SearchInput className="sm:max-w-xs" placeholder="Search student ID or name…" onSearch={setQ} />
        </div>
        {data.students.length === 0 ? (
          <EmptyState icon={PenLine} title="No paid students in this room" description="Only students who paid for this subject are scored." />
        ) : (
          <div className="overflow-x-auto">
            <table className="dt-stack w-full text-sm sm:min-w-[560px]">
              <thead className="text-left text-xs text-fg-muted">
                <tr className="border-b border-border">
                  <th data-plain className="px-4 py-2 font-medium">Seat</th>
                  <th data-plain className="px-4 py-2 font-medium">Student</th>
                  <th data-plain className="px-4 py-2 font-medium">Score / {data.max_score}</th>
                </tr>
              </thead>
              <tbody>
                {data.students
                  .filter((s) => matches(q, s.student_code, s.full_name, s.batch, s.seat))
                  .map((s) => {
                    const value = text(s.assignment_id, s.score);
                    const err = s.can_score ? (parseScore(value, data.max_score).error ?? serverError(s.assignment_id)) : undefined;
                    return (
                      <tr
                        key={s.assignment_id}
                        className={cn("border-b border-border transition-colors last:border-0", s.can_score ? "hover:bg-surface-hover" : "bg-danger-soft/40")}
                      >
                        <td className="px-4 py-2 max-sm:absolute max-sm:top-3.5 max-sm:right-3.5">
                          <span className="grid size-8 place-items-center rounded-lg bg-surface-active text-sm font-bold tabular-nums">{s.seat}</span>
                        </td>
                        <td className="px-4 py-2">
                          <div className="flex items-center gap-2.5">
                            <Avatar name={s.full_name} size="sm" colorful />
                            <div className="min-w-0">
                              <p className={cn("font-medium", !s.can_score && "text-fg-muted")}>{s.full_name}</p>
                              <p className="text-xs text-fg-muted">
                                {s.student_code}
                                {s.batch && ` · Batch ${s.batch}`}
                                {s.attendance === "delay" && " · came late"}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td data-label={`Score / ${data.max_score}`} className="px-4 py-2 align-top">
                          {s.can_score ? (
                            <Input
                              data-score-box
                              aria-label={`Score for ${s.full_name}`}
                              inputMode="decimal"
                              autoComplete="off"
                              placeholder="—"
                              disabled={!canEdit || save.pending}
                              value={value}
                              error={err}
                              onKeyDown={nextOnEnter}
                              onChange={(e) => setDraftAndReport({ ...draft, [s.assignment_id]: e.target.value })}
                              containerClassName="w-28"
                              className="text-right font-semibold tabular-nums"
                            />
                          ) : (
                            <span className="inline-flex items-center gap-1.5 pt-1.5" title="Marked Reject in Attendance: absent, no score">
                              <Badge tone="danger">
                                <UserX className="size-3" aria-hidden="true" /> Absent
                              </Badge>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card title="This room" className="order-1 2xl:sticky 2xl:top-4 2xl:order-2 2xl:self-start">
        <div className="mb-4 flex justify-center">
          <ProgressRing value={filled.length} max={Math.max(scorable.length, 1)} label={filled.length} sublabel={`of ${scorable.length} scored`} />
        </div>
        <dl className="grid grid-cols-2 gap-2 text-center text-sm">
          <div className="rounded-xl bg-info-soft px-2 py-2 text-info-soft-fg">
            <dd className="text-xl font-bold tabular-nums">{average === null ? "—" : average.toFixed(1)}</dd>
            <dt className="text-[11px]">Average</dt>
          </div>
          <div className="rounded-xl bg-danger-soft px-2 py-2 text-danger-soft-fg">
            <dd className="text-xl font-bold tabular-nums">{absent}</dd>
            <dt className="text-[11px]">Absent</dt>
          </div>
        </dl>
        {editable && (
          <Button
            className="mt-4 w-full"
            disabled={!attendanceSaved || invalid || Object.keys(draft).length === 0}
            onClick={() => void save.run(data)}
            loading={save.pending}
            loadingText="Saving…"
          >
            Save scores
          </Button>
        )}
        <p className="mt-2 text-xs text-fg-muted">
          {invalid
            ? "Fix the scores marked in red first."
            : data.saved_at
              ? "Saved. Blank boxes can be filled in later."
              : "You can save part of the room and finish later."}
        </p>
      </Card>
    </div>
  );
}
