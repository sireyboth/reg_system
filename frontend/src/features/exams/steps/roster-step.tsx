"use client";

import { useState } from "react";
import { CalendarDays, ClipboardList, Download, Info, Moon, PenLine, Printer, TriangleExclamationPoint } from "@/components/icons";
import { Button, Card, ErrorState, Input, LoadingSpinner, SearchInput, useToast } from "@/components/ui";
import { downloadFile } from "@/features/students/api";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { examDownloads, examsApi, type ExamPeriodDetail, type RosterDay, type RosterSigner } from "../api";
import { RosterSheet } from "../roster-sheet";
import { matches } from "../shared";
import { Callout, CardHeading, DayTabs, ToneIcon, type Tone } from "../ui";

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
        <DayTabs
          days={period.days}
          value={dayId}
          onChange={setDayId}
          extra={{ label: "All days (for printing)", selected: dayId === null, onSelect: () => setDayId(null) }}
        />
      </Card>

      {!!error && <ErrorState error={error} onRetry={refetch} />}
      {loading && !data && <LoadingSpinner label="Loading roster…" />}

      {data && <SignersEditor periodId={period.id} signers={data.signers} editable={can("exam-periods.update")} onSaved={refetch} />}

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
const SIGNER_TONES: Tone[] = ["indigo", "purple", "orange", "cyan"];

/**
 * The four signature blocks under the roster. Saved per exam period; a new period starts from the last saved ones.
 * A block left completely blank is not printed.
 */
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
      title={<CardHeading icon={PenLine} tone="purple">Signature blocks</CardHeading>}
      description="Printed under the roster on every page and in Excel. Leave a block empty to hide it. The right block also gets the day's lunar and solar date."
      actions={
        editable && (
          <Button size="sm" variant="outline" onClick={() => void save.run()} loading={save.pending} disabled={!changed}>
            Save
          </Button>
        )
      }
    >
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {draft.map((s, i) => (
          <fieldset key={i} className="flex flex-col gap-2 rounded-2xl border border-border bg-surface-muted p-3">
            <legend className="sr-only">{SIGNER_LABELS[i]}</legend>
            <p aria-hidden="true" className="mb-1 flex items-center gap-2 text-sm font-semibold">
              <ToneIcon icon={PenLine} tone={SIGNER_TONES[i]} size="sm" />
              {SIGNER_LABELS[i]}
            </p>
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
