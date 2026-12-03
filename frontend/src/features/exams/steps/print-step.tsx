"use client";

import { useMemo, useState } from "react";
import { Download, Printer } from "@/components/icons";
import { Button, Card, ErrorState, Input, LoadingSpinner, SearchInput, useToast } from "@/components/ui";
import { downloadFile } from "@/features/students/api";
import { ChoiceSelect } from "@/features/students/shared";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { examDownloads, examsApi, type ExamPeriodDetail, type ScheduleRow } from "../api";
import { PRINT_TYPES, type PrintType } from "../print-types";
import { formatDay, matches } from "../shared";

/** Choose what to print; Print opens a clean page (the browser's Print dialog also saves it as PDF). */
export function PrintStep({ period }: { period: ExamPeriodDetail }) {
  const { can } = useAuth();
  const toast = useToast();
  const [type, setType] = useState<PrintType>("student");
  const [value, setValue] = useState("");
  const { data: rows, loading, error, refetch } = useRequest((s) => examsApi.rows(period.id, {}, s), period.id);
  const def = PRINT_TYPES.find((t) => t.id === type)!;

  const [find, setFind] = useState("");
  const options = useMemo(() => optionsFor(type, rows ?? []).filter((o) => matches(find, o.label)), [type, rows, find]);

  const filter = def.filter && value ? { [def.filter]: value } : {};
  const excel = useAsyncAction(
    () =>
      type === "attendance"
        ? downloadFile(examDownloads.attendance(period.id), filter, "attendance-list.xlsx")
        : type === "room"
        ? downloadFile(examDownloads.room(period.id), filter, "room-list.xlsx")
        : downloadFile(examDownloads.schedule(period.id), filter, "exam-schedule.xlsx"),
    {
      onError: (err) => toast.error("Export failed", { description: getErrorMessage(err) }),
    },
  );

  const openPrint = () => {
    const params = new URLSearchParams({ type });
    if (value) params.set("value", value);
    window.open(`/exams/${period.id}/print?${params}`, "_blank");
  };

  if (!rows) {
    return error ? <ErrorState error={error} onRetry={refetch} /> : loading ? <LoadingSpinner label="Loading the schedule…" /> : null;
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
      <Card title="What to print" description="Lists are sorted Subject A–Z, then Lecturer A–Z.">
        <div className="grid gap-2 sm:grid-cols-2">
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
              className={cn(
                "flex min-h-16 flex-col gap-0.5 rounded-lg border px-3 py-2.5 text-left transition-colors",
                t.id === type ? "border-transparent bg-surface-active" : "border-border hover:bg-surface-hover",
              )}
            >
              <span className="text-sm font-medium">{t.label}</span>
              <span className="text-xs text-fg-muted">{t.description}</span>
            </button>
          ))}
        </div>
      </Card>

      <Card title={def.label} description={rows.length === 0 ? "Nothing is scheduled yet." : `${rows.length} seats in the schedule.`}>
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
          {type === "label" && <ScoreDueInput periodId={period.id} initial={period.score_due_text ?? ""} editable={can("exam-periods.update")} />}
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
          <p className="text-xs text-fg-muted">To save a PDF, choose &ldquo;Save as PDF&rdquo; as the printer in the print dialog.</p>
        </div>
      </Card>
    </div>
  );
}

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
      {text !== saved && <p className="text-xs text-warning-soft-fg">Save it first; the printed labels use the saved deadline.</p>}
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

