"use client";

import { useState, type FormEvent } from "react";
import { Download, GraduationCap, Search } from "@/components/icons";
import { Button, Card, EmptyState, Input, Select, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { attendanceApi, type ReportCardData, type Term } from "./api";
import { saveReportCards } from "./report-card-pdf";
import { AttendanceShell } from "./shell";
import { AlertBadge, scoreText } from "./ui";

const termKey = (t: Term) => `${t.year_level}-${t.semester}`;

/** The office: the report card of any student, as often as needed (students themselves: 3 times a semester). */
export function ReportCardsView() {
  const toast = useToast();
  const [code, setCode] = useState("");
  const [found, setFound] = useState<{ code: string; card: ReportCardData | null; terms: Term[] } | null>(null);
  const find = useAsyncAction((student_code: string, term?: Term) => attendanceApi.reportCards({ student_code, ...term }).then((r) => ({ code: student_code, card: r.data[0] ?? null, terms: r.terms })), {
    onSuccess: setFound,
    onError: () => setFound(null),
  });
  const pdf = useAsyncAction((card: ReportCardData) => saveReportCards([card], `report-card-${card.student.student_code}-Y${card.year_level}S${card.semester}.pdf`), {
    onError: (e) => toast.error("Could not make the PDF", { description: getErrorMessage(e) }),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim()) void find.run(code.trim());
  };
  const card = found?.card;

  return (
    <AttendanceShell description="Scores and attendance of one student in every subject, for the student and their parents.">
      <Card className="mb-5">
        <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Input id="report-code" label="Student ID" value={code} onChange={(e) => setCode(e.target.value)} containerClassName="sm:w-64" autoComplete="off" />
          <Button type="submit" leftIcon={Search} loading={find.pending} disabled={!code.trim()}>
            Show report card
          </Button>
          <p className="text-xs text-fg-muted sm:ml-auto sm:max-w-xs">For a whole class in one PDF, open the class and choose “Report cards”.</p>
        </form>
        {!!find.error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {getErrorMessage(find.error)}
          </p>
        )}
      </Card>

      {!found ? (
        <div className="idc-glass">
          <EmptyState icon={GraduationCap} title="Search a student" description="Type a student ID to see the report card and download it." />
        </div>
      ) : !card ? (
        <EmptyState icon={GraduationCap} title="No subjects in this semester" />
      ) : (
        <Card
          flush
          title={card.student.name_en || card.student.name_kh || card.student.student_code}
          description={[card.student.student_code, card.student.major, card.student.batch && `Batch ${card.student.batch}`, `Year ${card.year_level} / Semester ${card.semester}`].filter(Boolean).join(" · ")}
          actions={
            <>
              {found.terms.length > 1 && (
                <Select
                  aria-label="Semester"
                  className="w-44"
                  value={termKey(card)}
                  onValueChange={(v) => {
                    const term = found.terms.find((t) => termKey(t) === v);
                    if (term) void find.run(found.code, term);
                  }}
                  options={found.terms.map((t) => ({ value: termKey(t), label: `Year ${t.year_level} / Semester ${t.semester}` }))}
                />
              )}
              <Button leftIcon={Download} loading={pdf.pending} loadingText="Making the PDF…" onClick={() => void pdf.run(card)}>
                Download PDF
              </Button>
            </>
          }
        >
          <CardTable card={card} />
        </Card>
      )}
    </AttendanceShell>
  );
}

function CardTable({ card }: { card: ReportCardData }) {
  const th = "border-b border-border px-2.5 py-2.5 text-center text-xs font-semibold text-fg-muted whitespace-nowrap";
  const td = "border-b border-border px-2.5 py-2.5 text-center tabular-nums";
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th className={cn(th, "min-w-52 text-left")}>Subject</th>
            {["P", "L", "E", "U", "Att.", "Homework", "Assign.", "Mid-Term", "Final"].map((h) => (
              <th key={h} className={th}>{h}</th>
            ))}
            <th className={cn(th, "bg-surface-muted")}>Total</th>
            <th className={th}>Grade</th>
            <th className={th}>GPA</th>
            <th className={th}>Result</th>
            <th className={cn(th, "min-w-44 text-left")}>Remarks</th>
          </tr>
        </thead>
        <tbody>
          {card.subjects.map((s) => (
            <tr key={s.class_id}>
              <td className="border-b border-border px-2.5 py-2.5">
                <p className="font-medium leading-tight">{s.subject}</p>
                <p className="text-xs text-fg-muted">{s.lecturer ?? "No lecturer"}</p>
              </td>
              {[s.totals.present, s.totals.late, s.totals.excused, s.totals.unexcused].map((v, i) => (
                <td key={i} className={td}>{v}</td>
              ))}
              {(["attendance", "homework", "assignment", "midterm", "final"] as const).map((part) => (
                <td key={part} className={td}>
                  {scoreText(s[part])}
                  <span className="block text-[11px] text-fg-muted">/{s.max[part]}</span>
                </td>
              ))}
              <td className={cn(td, "bg-surface-muted font-bold")}>{scoreText(s.total)}</td>
              <td className={cn(td, "font-bold", !s.passed && "text-danger")}>{s.letter}</td>
              <td className={td}>{s.grade_point.toFixed(1)}</td>
              <td className={td}>{s.passed ? "Pass" : "Fail"}</td>
              <td className="border-b border-border px-2.5 py-2.5">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <AlertBadge alert={s.alert} />
                  {[s.remark, s.attendance_remark].filter(Boolean).join(" · ")}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
