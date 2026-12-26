"use client";

import { useState } from "react";
import { Button, Input, Modal, useToast } from "@/components/ui";
import { Callout } from "@/features/exams/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { calendarApi, type ImportIssue, type ImportReport } from "./api";
import { dateText } from "./events";

type Answer = { date: string; confirmed: boolean; isExam: boolean };

/** Choose the file, check what was read, confirm every date that looks wrong, then save. */
export function ImportModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [answers, setAnswers] = useState<Record<number, Answer>>({});

  const preview = useAsyncAction((f: File) => calendarApi.import(f, true), {
    onSuccess: (r) => {
      setReport(r);
      setAnswers(Object.fromEntries(r.issues.map((i) => [i.row, { date: i.suggestion ?? i.date, confirmed: false, isExam: i.can_be_exam }])));
    },
  });
  const save = useAsyncAction(
    () => {
      const entries = Object.entries(answers);
      return calendarApi.import(file!, false, Object.fromEntries(entries.map(([row, a]) => [row, a.date])), entries.filter(([, a]) => a.isExam).map(([row]) => Number(row)));
    },
    {
      onSuccess: (r) => {
        toast.success(`${r.events} dates saved`);
        onImported();
        onClose();
      },
    },
  );
  const left = report?.issues.filter((i) => !answers[i.row]?.confirmed).length ?? 0;
  const pending = preview.pending || save.pending;
  const answer = (row: number, change: Partial<Answer>) => setAnswers((a) => ({ ...a, [row]: { ...a[row], ...change } }));
  const error = save.error ?? preview.error;

  return (
    <Modal
      open
      size="xl"
      title="Import the academic calendar"
      description="Excel or CSV with the columns Subject and Start Date (month/day/year)."
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button onClick={() => void save.run()} loading={save.pending} disabled={!report || !report.events || left > 0 || preview.pending}>
            {left ? `${left} still to confirm` : "Save to the calendar"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input
          id="calendar-file"
          type="file"
          label="File"
          accept=".xlsx,.csv"
          disabled={pending}
          onChange={(e) => {
            const chosen = e.target.files?.[0] ?? null;
            setFile(chosen);
            setReport(null);
            if (chosen) void preview.run(chosen);
          }}
        />
        {preview.pending && <p className="text-sm text-fg-muted">Reading the file…</p>}
        {!!error && <Callout tone="danger">{getErrorMessage(error)}</Callout>}
        {report && (
          <>
            <Callout tone="info" title={`${report.events} dates for ${report.batches.join(", ") || "no batch"}. Semesters: ${report.terms}.`}>
              These semesters are replaced by what is in the file. Other semesters stay as they are.
            </Callout>
            {report.problems.length > 0 && (
              <Callout tone="warning" title={`${report.problems.length} rows skipped`}>
                <ul className="max-h-32 overflow-y-auto">
                  {report.problems.map((p) => <li key={p.row}>Row {p.row}: {p.message}</li>)}
                </ul>
              </Callout>
            )}
            {report.issues.length > 0 && (
              <section aria-label="Dates to check">
                <h3 className="mb-2 font-semibold">Dates to check ({report.issues.length})</h3>
                <ul className="space-y-2">
                  {report.issues.map((i) => <Issue key={i.row} issue={i} answer={answers[i.row]} onChange={(c) => answer(i.row, c)} />)}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function Issue({ issue, answer, onChange }: { issue: ImportIssue; answer: Answer; onChange: (change: Partial<Answer>) => void }) {
  return (
    <li className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-[minmax(0,1fr)_11rem_auto] sm:items-center">
      <div className="min-w-0 text-sm">
        <p className="font-medium">{issue.title}</p>
        <p className="text-fg-muted">
          Row {issue.row} · in the file: {dateText(issue.date)}. {issue.problem}
          {!issue.suggestion && " Type the right date, or keep this one."}
        </p>
        {issue.can_be_exam && (
          <label className="mt-1 flex items-center gap-2">
            <input type="checkbox" checked={answer.isExam} onChange={(e) => onChange({ isExam: e.target.checked, confirmed: false })} />
            Save it as the exam date
          </label>
        )}
      </div>
      <Input id={`fix-${issue.row}`} type="date" aria-label={`Date of ${issue.title}`} value={answer.date} onChange={(e) => onChange({ date: e.target.value, confirmed: false })} />
      <Button variant={answer.confirmed ? "primary" : "outline"} size="sm" disabled={!answer.date} aria-pressed={answer.confirmed} onClick={() => onChange({ confirmed: !answer.confirmed })}>
        {answer.confirmed ? "Confirmed" : "Confirm"}
      </Button>
    </li>
  );
}
