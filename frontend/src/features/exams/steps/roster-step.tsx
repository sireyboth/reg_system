"use client";

import { useState } from "react";
import { Download, Printer, TriangleExclamationPoint } from "@/components/icons";
import { Button, Card, ErrorState, Input, LoadingSpinner, SearchInput, useToast } from "@/components/ui";
import { downloadFile } from "@/features/students/api";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { examDownloads, examsApi, type ExamPeriodDetail, type RosterDay, type RosterSigner } from "../api";
import { RosterSheet } from "../roster-sheet";
import { formatDay, matches } from "../shared";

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
        title="Roster of Examination Graders"
        description="Filled from the schedule. Sheets = students marked Present or Delay. Signature and handover columns stay blank for handwriting."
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
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Exam day">
          {period.days.map((d) => (
            <button
              key={d.id}
              type="button"
              role="tab"
              aria-selected={d.id === dayId}
              onClick={() => setDayId(d.id)}
              className={cn("min-h-9 rounded-lg px-3 text-sm", d.id === dayId ? "bg-surface-active font-semibold" : "text-fg-muted hover:bg-surface-hover")}
            >
              {formatDay(d.date)}
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={dayId === null}
            onClick={() => setDayId(null)}
            className={cn("min-h-9 rounded-lg px-3 text-sm", dayId === null ? "bg-surface-active font-semibold" : "text-fg-muted hover:bg-surface-hover")}
          >
            All days (for printing)
          </button>
        </div>
      </Card>

      {!!error && <ErrorState error={error} onRetry={refetch} />}
      {loading && !data && <LoadingSpinner label="Loading roster…" />}

      {data && <SignersEditor periodId={period.id} signers={data.signers} editable={can("exam-periods.update")} onSaved={refetch} />}

      {data && dayId === null && (
        <p className="text-sm text-fg-muted">
          {data.days.length} day{data.days.length === 1 ? "" : "s"} with exams. Print / PDF puts each day on its own page; Excel puts each day on its own sheet.
        </p>
      )}

      {data && dayId !== null && day && (
        <>
          <LunarDateEditor periodId={period.id} day={day} editable={can("exam-periods.update")} onSaved={refetch} />
          {day.rows.some((r) => r.sheets === null) && (
            <p className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-soft p-3 text-sm text-warning-soft-fg">
              <TriangleExclamationPoint className="mt-0.5 size-4 shrink-0" />
              {day.rows.filter((r) => r.sheets === null).length} room(s) have no saved attendance yet, so their sheet count is blank. Record it on the
              Attendance step.
            </p>
          )}
          <div className="overflow-x-auto rounded-xl border border-border bg-white p-2">
            <RosterSheet roster={data} day={{ ...day, rows: day.rows.filter((r) => matches(q, r.subject, r.lecturer, r.lecturer_code, r.room, r.time)) }} />
          </div>
          {q && <p className="text-xs text-fg-muted">The search only narrows this view. Print / PDF and Excel still include every row.</p>}
        </>
      )}
    </div>
  );
}

const SIGNER_LABELS = ["Left: approved by", "Middle: received by", "Right: prepared by"];

/** The three signature blocks under the roster. Saved per exam period; a new period starts from the last saved ones. */
function SignersEditor({ periodId, signers, editable, onSaved }: { periodId: number; signers: RosterSigner[]; editable: boolean; onSaved: () => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState(signers);
  const [prev, setPrev] = useState(signers);
  if (prev !== signers) {
    setPrev(signers);
    setDraft(signers);
  }
  const changed = JSON.stringify(draft) !== JSON.stringify(signers);
  const save = useAsyncAction(() => examsApi.saveRosterSigners(periodId, draft), {
    onSuccess: () => {
      toast.success("Signers saved");
      onSaved();
    },
    onError: (err) => toast.error("Not saved", { description: getErrorMessage(err) }),
  });
  const set = (i: number, key: keyof RosterSigner, value: string) => setDraft((d) => d.map((s, j) => (j === i ? { ...s, [key]: value } : s)));

  return (
    <Card
      title="Signature blocks"
      description="Printed under the roster on every page and in Excel. The right block also gets the day's lunar and solar date."
      actions={
        editable && (
          <Button size="sm" variant="outline" onClick={() => void save.run()} loading={save.pending} disabled={!changed}>
            Save
          </Button>
        )
      }
    >
      <div className="grid gap-4 md:grid-cols-3">
        {draft.map((s, i) => (
          <fieldset key={i} className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{SIGNER_LABELS[i]}</legend>
            <Input label="Heading" value={s.heading} disabled={!editable} onChange={(e) => set(i, "heading", e.target.value)} />
            <Input label="Office / position" value={s.position} disabled={!editable} onChange={(e) => set(i, "position", e.target.value)} />
            <Input label="Name" value={s.name} disabled={!editable} onChange={(e) => set(i, "name", e.target.value)} />
          </fieldset>
        ))}
      </div>
    </Card>
  );
}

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
      title="Khmer lunar date"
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
