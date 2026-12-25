"use client";

import { useState } from "react";
import { CircleCheck, TriangleExclamationPoint, Upload } from "@/components/icons";
import { Button } from "@/components/ui";
import { Callout } from "@/features/exams/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { attendanceApi, type StudentImportReport } from "./api";

/** Put the students of an Excel list in the class: choose the file, look at who was found, then add them. */
export function StudentImport({ classId, onImported, onPending }: { classId: number; onImported: (r: StudentImportReport) => void; /** The dialog must stay open while a request runs. */ onPending: (busy: boolean) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<StudentImportReport | null>(null);
  const run = useAsyncAction(
    async (chosen: File, dryRun: boolean) => {
      onPending(true);
      try {
        return await attendanceApi.importStudents(classId, chosen, dryRun);
      } catch (err) {
        // A file that cannot be read comes back as a report with the reason.
        if (err instanceof ApiError && err.status === 422 && err.data && typeof err.data === "object" && "fatal" in err.data) return err.data as StudentImportReport;
        throw err;
      } finally {
        onPending(false);
      }
    },
    { onSuccess: (r) => (r.dry_run || r.fatal ? setReport(r) : onImported(r)) },
  );
  const choose = (chosen: File | null) => {
    setFile(chosen);
    setReport(null);
    if (chosen) void run.run(chosen, true);
  };

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="class-students-file" className="text-[13px] font-semibold">
          Excel or CSV file
        </label>
        <input
          id="class-students-file"
          type="file"
          accept=".xlsx,.csv"
          disabled={run.pending}
          onChange={(e) => choose(e.target.files?.[0] ?? null)}
          className="mt-2 block w-full rounded-lg border border-dashed border-border-strong bg-surface-muted p-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-primary-foreground"
        />
        <p className="mt-2 text-xs text-fg-muted">
          The file needs one column named <b>Student ID</b>. Other columns are not read. The students must already be in the main student list.
        </p>
      </div>

      {run.pending && !report && <p role="status" className="text-sm text-fg-muted">Checking the file…</p>}
      {!!run.error && <Callout tone="danger">{getErrorMessage(run.error)}</Callout>}
      {report?.fatal && <Callout tone="danger" title="This file cannot be used">{report.fatal}</Callout>}
      {report && !report.fatal && (
        <>
          <Callout tone={report.students.length ? "info" : "warning"} icon={CircleCheck} title={`${report.students.length} student${report.students.length === 1 ? "" : "s"} to add`}>
            {[`${report.total} in the file`, report.already && `${report.already} already in this class`].filter(Boolean).join(" · ")}. Nothing is saved yet.
          </Callout>
          {report.problems.length > 0 && (
            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
                <TriangleExclamationPoint className="size-4 text-warning" aria-hidden="true" />
                Please check ({report.problems.length})
              </h3>
              <ul className="max-h-44 divide-y divide-border overflow-auto rounded-lg border border-border text-sm">
                {report.problems.map((p) => (
                  <li key={`${p.row}-${p.message}`} className="flex gap-3 px-3 py-2">
                    <span className="w-14 shrink-0 tabular-nums text-fg-muted">Row {p.row}</span>
                    <span>{p.message}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {report.students.length > 0 && (
            <>
              <ul className="max-h-60 divide-y divide-border overflow-auto rounded-lg border border-border text-sm">
                {report.students.map((s) => (
                  <li key={s.id} className="px-3 py-2">
                    <span className="font-semibold">{s.name_en || s.name_kh}</span>
                    <span className="block text-xs text-fg-muted">{[s.student_code, s.major, s.batch].filter(Boolean).join(" · ")}</span>
                  </li>
                ))}
              </ul>
              <Button fullWidth leftIcon={Upload} loading={run.pending} loadingText="Adding…" onClick={() => file && void run.run(file, false)}>
                Add {report.students.length} student{report.students.length === 1 ? "" : "s"} to the class
              </Button>
            </>
          )}
        </>
      )}
    </div>
  );
}
