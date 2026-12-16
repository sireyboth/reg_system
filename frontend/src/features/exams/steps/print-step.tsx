"use client";

import { useMemo, useState } from "react";
import {
  Armchair,
  BookOpen,
  Building,
  CalendarDays,
  ClipboardList,
  Copy,
  Download,
  IdCard,
  Info,
  Layers,
  Printer,
  Tag,
  User,
  UserCheck,
  Users,
  type IconComponent,
} from "@/components/icons";
import { Button, Card, Checkbox, ErrorState, Input, LoadingSpinner, SearchInput, useToast } from "@/components/ui";
import { downloadFile } from "@/features/students/api";
import { ChoiceSelect } from "@/features/students/shared";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { examDownloads, examsApi, type ExamPeriodDetail, type ScheduleRow } from "../api";
import { COLUMN_LABELS, loadHidden, PRINT_TYPES, printColumns, saveHidden, type PrintColumn, type PrintType } from "../print-types";
import { formatDay, matches } from "../shared";
import { SignersEditor } from "../signers-editor";
import { CardHeading, ToneIcon, toneStyle, type Tone } from "../ui";

const LOOK: Record<PrintType, { icon: IconComponent; tone: Tone }> = {
  student: { icon: User, tone: "blue" },
  batch: { icon: Users, tone: "purple" },
  subject: { icon: BookOpen, tone: "green" },
  lecturer: { icon: IdCard, tone: "orange" },
  room: { icon: Building, tone: "cyan" },
  day: { icon: CalendarDays, tone: "indigo" },
  attendance: { icon: UserCheck, tone: "rose" },
  label: { icon: Tag, tone: "orange" },
  score: { icon: ClipboardList, tone: "green" },
  copies: { icon: Copy, tone: "cyan" },
  all: { icon: Layers, tone: "purple" },
};

/** Choose what to print; Print opens a clean page (the browser's Print dialog also saves it as PDF). */
export function PrintStep({ period }: { period: ExamPeriodDetail }) {
  const { can } = useAuth();
  const toast = useToast();
  const [type, setType] = useState<PrintType>("student");
  const [value, setValue] = useState("");
  const { data: rows, loading, error, refetch } = useRequest((s) => examsApi.rows(period.id, {}, s), period.id);
  const def = PRINT_TYPES.find((t) => t.id === type)!;
  // Kept here after saving: the period passed in is not refetched.
  const [scoreSigners, setScoreSigners] = useState(period.score_signers);

  const [find, setFind] = useState("");
  const options = useMemo(() => optionsFor(type, rows ?? []).filter((o) => matches(find, o.label)), [type, rows, find]);

  const filter = def.filter && value ? { [def.filter]: value } : {};
  const excel = useAsyncAction(
    () =>
      type === "attendance"
        ? downloadFile(examDownloads.attendance(period.id), filter, "attendance-list.xlsx")
        : type === "room"
        ? downloadFile(examDownloads.room(period.id), filter, "room-list.xlsx")
        : type === "score"
        ? downloadFile(examDownloads.score(period.id), filter, "score-list.xlsx")
        : downloadFile(examDownloads.schedule(period.id), filter, "exam-schedule.xlsx"),
    {
      onError: (err) => toast.error("Export failed", { description: getErrorMessage(err) }),
    },
  );

  // Columns to leave off the printed table, remembered per print type in this browser.
  const [hiddenByType, setHiddenByType] = useState<Partial<Record<PrintType, PrintColumn[]>>>({});
  const columns = printColumns(type);
  const hidden = (hiddenByType[type] ?? loadHidden(type)).filter((c) => columns.includes(c));
  const toggleColumn = (col: PrintColumn, show: boolean) => {
    const next = show ? hidden.filter((c) => c !== col) : [...hidden, col];
    setHiddenByType((h) => ({ ...h, [type]: next }));
    saveHidden(type, next);
  };

  const openPrint = () => {
    const params = new URLSearchParams({ type });
    if (value) params.set("value", value);
    if (hidden.length) params.set("hide", hidden.join(","));
    window.open(`/exams/${period.id}/print?${params}`, "_blank");
  };

  if (!rows) {
    return error ? <ErrorState error={error} onRetry={refetch} /> : loading ? <LoadingSpinner label="Loading the schedule…" /> : null;
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
      <Card title={<CardHeading icon={Printer} tone="purple">What to print</CardHeading>} description="Lists are sorted Subject A–Z, then Lecturer A–Z.">
        <div className="grid gap-2.5 sm:grid-cols-2 2xl:grid-cols-3">
          {PRINT_TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={t.id === type}
              onClick={() => {
                setType(t.id);
                setValue("");
                setFind("");
              }}
              style={toneStyle(LOOK[t.id].tone)}
              className="exam-tile flex min-h-16 items-start gap-3 rounded-xl px-3 py-3 text-left"
            >
              <ToneIcon icon={LOOK[t.id].icon} tone={LOOK[t.id].tone} size="sm" />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-semibold">{t.label}</span>
                <span className="text-xs text-fg-muted">{t.description}</span>
              </span>
            </button>
          ))}
        </div>
      </Card>

      <Card
        // Spans both rows so, while sticky, it stays in its own column and never slides over the signature blocks.
        className="exam-accent-top lg:sticky lg:top-4 lg:row-span-2 lg:self-start"
        title={<CardHeading icon={LOOK[type].icon} tone={LOOK[type].tone}>{def.label}</CardHeading>}
        description={
          rows.length === 0 ? (
            "Nothing is scheduled yet."
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <Armchair className="size-3.5" aria-hidden="true" />
              {rows.length} seats in the schedule.
            </span>
          )
        }
      >
        <div className="flex flex-col gap-4">
          {def.filter && (
            <SearchInput key={type} label={`Find ${def.pick?.toLowerCase()}`} placeholder={`Find ${def.pick?.toLowerCase()}…`} onSearch={setFind} />
          )}
          {def.filter && (
            <ChoiceSelect
              label={def.pick}
              emptyLabel={def.allLabel}
              value={value}
              onChange={setValue}
              options={options}
            />
          )}
          {columns.length > 0 && (
            <fieldset className="flex flex-col gap-2 rounded-lg border border-border p-3">
              <legend className="px-1 text-[13px] font-semibold">Columns to print</legend>
              <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                {columns.map((col) => (
                  <Checkbox
                    key={col}
                    label={COLUMN_LABELS[col]}
                    checked={!hidden.includes(col)}
                    onCheckedChange={(on) => toggleColumn(col, on)}
                  />
                ))}
              </div>
              <p className="text-xs text-fg-muted">Remembered on this computer for {def.label.toLowerCase()}. Applies to Print / PDF.</p>
            </fieldset>
          )}
          {(type === "label" || type === "score") && <ScoreDueInput periodId={period.id} initial={period.score_due_text ?? ""} editable={can("exam-periods.update")} />}
          <div className="flex flex-wrap gap-2">
            <Button leftIcon={Printer} onClick={openPrint} disabled={rows.length === 0 || (def.requiresValue && !value)}>
              Print / PDF
            </Button>
            {can("exam-periods.export") && def.excel && (
              <Button variant="outline" leftIcon={Download} onClick={() => void excel.run()} loading={excel.pending} loadingText="Exporting…" disabled={rows.length === 0}>
                Excel
              </Button>
            )}
          </div>
          <p className="flex items-start gap-1.5 text-xs text-fg-muted">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            To save a PDF, choose &ldquo;Save as PDF&rdquo; as the printer in the print dialog.
          </p>
        </div>
      </Card>

      {type === "score" && (
        <div className="min-w-0 lg:col-start-1">
          <SignersEditor
            signers={scoreSigners}
            labels={SCORE_SIGNER_LABELS}
            description="Printed under every score list and in Excel. Leave a block empty to hide it. The exam stamp goes under the right block."
            editable={can("exam-periods.update")}
            save={(signers) => examsApi.saveScoreSigners(period.id, signers)}
            onSaved={setScoreSigners}
          />
        </div>
      )}
    </div>
  );
}

const SCORE_SIGNER_LABELS = ["Left: lecturer", "2nd: approved by", "3rd: optional", "Right: academic office"];

/** Item 1 of the label notice: the score hand-in deadline, saved with the period so every print uses it. */
function ScoreDueInput({ periodId, initial, editable }: { periodId: number; initial: string; editable: boolean }) {
  const toast = useToast();
  const [text, setText] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const save = useAsyncAction(() => examsApi.saveScoreDue(periodId, text.trim() || null), {
    onSuccess: (r) => {
      setSaved(r.score_due_text ?? "");
      setText(r.score_due_text ?? "");
      toast.success("Deadline saved");
    },
    onError: (err) => toast.error("Not saved", { description: getErrorMessage(err) }),
  });
  return (
    <div className="flex flex-col gap-2">
      <Input
        label="កាលបរិច្ឆេទប្រគល់ពិន្ទុ (score hand-in deadline)"
        placeholder="៣១ សីហា ២០២៦ ម៉ោង៖ ១១:០០នាទីព្រឹក"
        value={text}
        disabled={!editable}
        onChange={(e) => setText(e.target.value)}
      />
      {editable && (
        <Button size="sm" variant="outline" className="self-start" onClick={() => void save.run()} loading={save.pending} disabled={text === saved}>
          Save deadline
        </Button>
      )}
      {text !== saved && <p className="text-xs text-warning-soft-fg">Save it first; the printed labels and score lists use the saved deadline.</p>}
    </div>
  );
}

function optionsFor(type: PrintType, rows: ScheduleRow[]) {
  const unique = new Map<string, string>();
  for (const r of rows) {
    switch (type) {
      case "student":
        unique.set(String(r.candidate_id), `${r.student_code} · ${r.full_name}`);
        break;
      case "batch":
        if (r.batch) unique.set(r.batch, `Batch ${r.batch}`);
        break;
      case "subject":
        unique.set(String(r.subject_id), r.subject);
        break;
      case "lecturer":
      case "score":
        if (r.lecturer_id) unique.set(String(r.lecturer_id), r.lecturer ?? "");
        break;
      case "room":
      case "attendance":
      case "label":
        unique.set(String(r.room_id), `Room ${r.room}`);
        break;
      case "day":
        unique.set(String(r.day_id), formatDay(r.date));
        break;
    }
  }
  return [...unique.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
}

