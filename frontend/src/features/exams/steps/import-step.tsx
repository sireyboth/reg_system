"use client";

import { useState } from "react";
import { CircleCheck, CircleExclamationPoint, Download, Upload } from "@/components/icons";
import { Badge, Button, Card, SearchInput, Select, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { matches } from "../shared";
import { examsApi, type ExamImportReport, type ExamPeriodDetail, type ExamSubject, type ImportProblem, type Lecturer } from "../api";

const TEMPLATE_HEADER = "N.O,Full Name,Student ID,Phone Number,Major,Subject,Lecturer,Batch\n";

/**
 * Exam student file: Check file (nothing saved) shows what will happen and asks about names the
 * system does not know; Save import then saves with those choices.
 */
export function ImportStep({ period, onImported, onNext }: { period: ExamPeriodDetail; onImported: () => void; onNext: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ExamImportReport | null>(null);
  const [result, setResult] = useState<ExamImportReport | null>(null);
  const [mappings, setMappings] = useState<Record<string, number | string>>({});
  const [tab, setTab] = useState<"problems" | "all">("problems");
  const lecturers = useRequest((s) => examsApi.setupList<Lecturer>("lecturers", s), "lecturers");
  const subjects = useRequest((s) => examsApi.setupList<ExamSubject>("subjects", s), "subjects");

  const asReport = (err: unknown) => {
    if (err instanceof ApiError && err.status === 422 && err.data && typeof err.data === "object" && "fatal" in err.data) {
      return err.data as ExamImportReport;
    }
    throw err;
  };

  const check = useAsyncAction(async () => {
    if (!file) throw new Error("Choose a file first.");
    return examsApi.importFile(period.id, file, true, {}).catch(asReport);
  }, {
    onSuccess: (report) => {
      setPreview(report);
      setResult(null);
      setMappings(Object.fromEntries(report.unknown.map((u) => [u.key, u.choice])));
    },
  });

  const save = useAsyncAction(async () => {
    if (!file) throw new Error("Choose a file first.");
    return examsApi.importFile(period.id, file, false, mappings);
  }, {
    onSuccess: (report) => {
      setResult(report);
      setPreview(null);
      onImported();
      toast.success("Import saved", { description: `${report.ready} subject registrations for ${report.students} students.` });
    },
  });

  const downloadTemplate = () => {
    const blob = new Blob(["﻿" + TEMPLATE_HEADER], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "exam-import-template.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  };

  if (!can("exam-periods.import")) {
    return <Card title="Import" description="You do not have permission to import student files." />;
  }

  const report = result ?? preview;
  const busy = check.pending || save.pending;
  const error = check.error ?? save.error;

  return (
    <div className="flex flex-col gap-5">
      <Card
        title="Import student file"
        description="Excel or CSV exported from the other system: one row per student and subject. Nothing is saved until you click Save import."
        actions={
          <Button size="sm" variant="outline" leftIcon={Download} onClick={downloadTemplate}>
            Template
          </Button>
        }
      >
        <div className="flex flex-col gap-3">
          <input
            aria-label="Student file"
            type="file"
            accept=".xlsx,.csv"
            disabled={busy}
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setPreview(null);
              setResult(null);
            }}
            className="block w-full rounded-lg border border-dashed border-border-strong bg-surface-muted p-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-primary-foreground"
          />
          <p className="text-xs text-fg-muted">
            Columns (any order, English or Khmer headers): N.O, Full Name, Student ID, Phone Number, Major, Subject, Lecturer, Batch. Rows already
            imported into this exam are skipped, so the same file can be imported again safely.
          </p>
          {!!error && (
            <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
              {getErrorMessage(error)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" leftIcon={Upload} onClick={() => void check.run()} loading={check.pending} loadingText="Checking…" disabled={!file || busy}>
              Check file
            </Button>
            {preview && !preview.fatal && (
              <Button onClick={() => void save.run()} loading={save.pending} loadingText="Saving…" disabled={preview.ready === 0}>
                {preview.ready === 0 ? "Nothing new to import" : `Save import (${preview.ready} rows)`}
              </Button>
            )}
            {result && <Button onClick={onNext}>Go to payment</Button>}
          </div>
        </div>
      </Card>

      {report?.fatal && (
        <div className="flex items-start gap-3 rounded-lg border border-danger/30 bg-danger-soft p-4 text-sm text-danger-soft-fg">
          <CircleExclamationPoint className="mt-0.5 size-5 shrink-0" />
          <p>{report.fatal}</p>
        </div>
      )}

      {report && !report.fatal && (
        <>
          <div className={cn("rounded-lg px-4 py-2.5 text-sm font-medium", report.dry_run ? "bg-info-soft text-info-soft-fg" : "bg-success-soft text-success-soft-fg")}>
            {report.dry_run
              ? `Check of ${report.file_name}: nothing has been saved yet.`
              : `Saved ${report.file_name}. ${report.new_students} new students, ${report.new_subjects} new subjects, ${report.new_lecturers} new lecturers.`}
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label={report.dry_run ? "Ready" : "Imported"} value={report.ready} tone="text-success" />
            <Tile label="Names to confirm" value={report.unknown.length} tone="text-info" />
            <Tile label="Already imported, skipped" value={report.already_imported} />
            <Tile label="Errors, skipped" value={report.errors} tone="text-danger" />
          </div>

          {report.dry_run && report.unknown.length > 0 && (
            <Card title="Names the system does not know yet" description="Link each to an existing record or create a new one. The choice is remembered for the next import.">
              <div className="flex flex-col gap-2">
                {report.unknown.map((u) => {
                  const list = u.kind === "lecturer" ? lecturers.data ?? [] : subjects.data ?? [];
                  const sameAs = report.unknown
                    .filter((o) => o.kind === u.kind && o.key !== u.key && !String(mappings[o.key] ?? o.choice).startsWith("as:"))
                    .map((o) => ({ value: `as:${o.key}`, label: `Same as “${o.text}” (new in this file)${u.same_as === o.text ? " (suggested)" : ""}` }));
                  const options = [
                    { value: "new", label: `Create new ${u.kind}` },
                    ...sameAs,
                    ...list.map((x) => ({ value: String(x.id), label: x.name_en + (x.id === u.suggestion?.id ? " (suggested)" : "") })),
                  ];
                  return (
                    <div key={u.key} className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
                      <Badge tone="info">{u.kind === "lecturer" ? "Lecturer" : "Subject"}</Badge>
                      <span className="min-w-48 text-sm">
                        &ldquo;{u.text}&rdquo; <span className="text-fg-muted">in {u.rows} rows</span>
                      </span>
                      <span className="text-sm text-fg-muted">becomes</span>
                      <Select
                        aria-label={`What "${u.text}" means`}
                        options={options}
                        value={String(mappings[u.key] ?? "new")}
                        onValueChange={(v) => setMappings((m) => ({ ...m, [u.key]: v === "new" || v.startsWith("as:") ? v : Number(v) }))}
                        containerClassName="min-w-64 flex-1"
                      />
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          <ProblemTable problems={report.problems} tab={tab} onTab={setTab} limit={report.details_limit} />
        </>
      )}
    </div>
  );
}

function Tile({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <p className="text-[13px] text-fg-muted">{label}</p>
      <p className={cn("text-2xl font-bold tabular-nums", value > 0 && tone)}>{value}</p>
    </div>
  );
}

function ProblemTable({ problems, tab, onTab, limit }: { problems: ImportProblem[]; tab: "problems" | "all"; onTab: (t: "problems" | "all") => void; limit: number }) {
  const [q, setQ] = useState("");
  const shown = (tab === "problems" ? problems.filter((p) => p.kind !== "warning") : problems).filter((p) =>
    matches(q, p.row, p.student_code, p.full_name, p.major, p.subject, p.lecturer, p.batch, p.message),
  );
  if (problems.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-success">
        <CircleCheck className="size-4" /> Every row is valid.
      </p>
    );
  }
  return (
    <Card flush>
      <div className="flex flex-wrap gap-1 border-b border-border p-3">
        {(["problems", "all"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => onTab(t)}
            aria-pressed={tab === t}
            className={cn("min-h-9 rounded-lg px-3 text-sm", tab === t ? "bg-surface-active font-semibold" : "text-fg-muted hover:bg-surface-hover")}
          >
            {t === "problems" ? `Skipped rows (${problems.filter((p) => p.kind !== "warning").length})` : `All notes (${problems.length})`}
          </button>
        ))}
        <SearchInput className="ml-auto sm:max-w-xs" placeholder="Search ID, name, subject…" onSearch={setQ} />
      </div>
      <div className="max-h-[480px] overflow-auto">
        <table className="w-full min-w-[960px] text-sm">
          <thead className="sticky top-0 bg-surface text-left text-xs text-fg-muted">
            <tr className="border-b border-border">
              {["Row", "Student ID", "Full name", "Major", "Subject", "Lecturer", "Batch", "Result"].map((h) => (
                <th key={h} className="px-3 py-2 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((p, i) => (
              <tr key={i} className="border-b border-border last:border-0">
                <td className="px-3 py-2 tabular-nums text-fg-muted">{p.row}</td>
                <td className="px-3 py-2 tabular-nums">{p.student_code ?? "—"}</td>
                <td className="px-3 py-2">{p.full_name ?? "—"}</td>
                <td className="px-3 py-2 text-fg-muted">{p.major ?? "—"}</td>
                <td className="px-3 py-2">{p.subject ?? "—"}</td>
                <td className="px-3 py-2">{p.lecturer ?? "—"}</td>
                <td className="px-3 py-2 text-fg-muted">{p.batch ?? "—"}</td>
                <td className="px-3 py-2">
                  <Badge tone={p.kind === "error" ? "danger" : p.kind === "skip" ? "neutral" : "warning"}>{p.message}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {problems.length >= limit && <p className="p-3 text-xs text-fg-muted">Only the first {limit} notes are listed.</p>}
    </Card>
  );
}
