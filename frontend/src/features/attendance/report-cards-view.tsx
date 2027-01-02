"use client";

import { useState, type FormEvent } from "react";
import { Download, GraduationCap, Search, Send } from "@/components/icons";
import { Button, Card, ConfirmationDialog, EmptyState, Input, Select, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { attendanceApi, type ParentSend, type ReportCardData, type Term } from "./api";
import { reportCardFile, reportFileName, saveReportCards } from "./report-card-pdf";
import { AttendanceShell } from "./shell";
import { AlertBadge, dayText, scoreText } from "./ui";

const termKey = (t: Term) => `${t.year_level}-${t.semester}`;

/** The office: the report card of any student, as often as needed (students themselves: 3 times a semester). */
export function ReportCardsView() {
  const toast = useToast();
  const [code, setCode] = useState("");
  const [found, setFound] = useState<{ code: string; card: ReportCardData | null; terms: Term[]; telegram: string; sends: ParentSend[]; bot: string | null } | null>(null);
  const find = useAsyncAction((student_code: string, term?: Term) => attendanceApi.reportCards({ student_code, ...term }).then((r) => ({ code: student_code, card: r.data[0] ?? null, terms: r.terms, telegram: r.parent_telegram ?? "", sends: r.sends ?? [], bot: r.parent_bot ?? null })), {
    onSuccess: setFound,
    onError: () => setFound(null),
  });
  const pdf = useAsyncAction((card: ReportCardData) => saveReportCards([card], reportFileName(card)), {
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
        <>
        {/* Without the bot nothing can be sent from here: the office downloads the PDF and sends it itself. */}
        {found.bot ? (
          <SendToParent
            key={`${card.student.id}-${termKey(card)}`}
            card={card}
            saved={found.telegram}
            bot={found.bot}
            onSent={(telegram, sends) => setFound((f) => f && { ...f, telegram, sends })}
          />
        ) : (
          <p className="mb-5 text-sm text-fg-muted">
            To send it to a parent, click <span className="font-semibold text-fg">Download PDF</span> and attach the file in Telegram.
            {found.telegram && ` Parent's Telegram: ${found.telegram}`}
          </p>
        )}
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
          {card.subjects.length > 0 && <CardTable card={card} />}
          {card.before_transfer.length > 0 && <BeforeTransferTable card={card} />}
        </Card>
        <SendHistory sends={found.sends} />
        </>
      )}
    </AttendanceShell>
  );
}

/** The parent's Telegram and one confirmation: the office bot sends them the PDF. */
function SendToParent({ card, saved, bot, onSent }: { card: ReportCardData; saved: string; bot: string; onSent: (telegram: string, sends: ParentSend[]) => void }) {
  const toast = useToast();
  const [contact, setContact] = useState(saved);
  const [confirming, setConfirming] = useState(false);
  const value = contact.trim();
  const valid = /^(@?[A-Za-z][A-Za-z0-9_]{3,31}|\+?[0-9][0-9 ]{7,19})$/.test(value);
  const file = reportFileName(card);
  const send = useAsyncAction(
    async () => attendanceApi.sendReportCard(card.student.id, { parent_telegram: value, year_level: card.year_level, semester: card.semester, file: await reportCardFile([card], file) }),
    {
      onSuccess: (sends) => {
        onSent(value, sends);
        toast.success("Report card sent to the parent");
      },
      onError: (e) => toast.error("Not sent", { description: getErrorMessage(e) }),
    },
  );

  return (
    <Card title="Send to parent on Telegram" className="mb-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Input
          id="parent-telegram"
          label="Parent's Telegram"
          placeholder="012 345 678 or @username"
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          error={value && !valid ? "Type a phone number or a @username." : undefined}
          containerClassName="sm:w-72"
          autoComplete="off"
        />
        <Button leftIcon={Send} disabled={!valid} loading={send.pending} loadingText="Sending…" onClick={() => setConfirming(true)}>
          Confirm and send
        </Button>
      </div>
      <p className="mt-2 text-sm text-fg-muted">
        Sends <span className="font-semibold text-fg">{file}</span>.{" "}
        The parent must first open{" "}
        <a href={bot} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline">
          {bot.replace("https://", "")}
        </a>
        , press Start and share their phone number.
      </p>
      <ConfirmationDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Send this report card to the parent?"
        description={`${file} is sent to ${value} on Telegram.`}
        confirmLabel="Confirm"
        onConfirm={() => void send.run()}
      />
    </Card>
  );
}

const sentAt = (iso: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Phnom_Penh" }).format(new Date(iso));

/** Who sent what to the parent, and when. */
function SendHistory({ sends }: { sends: ParentSend[] }) {
  return (
    <Card title="Sent to parent: history" className="mt-5">
      {sends.length === 0 ? (
        <p className="text-sm text-fg-muted">Nothing has been sent for this student yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {sends.map((s) => (
            <li key={s.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 text-sm">
              <span>
                <span className="font-semibold tabular-nums">{sentAt(s.sent_at)}</span>
                <span className="text-fg-muted"> · by {s.sent_by ?? "a removed user"}</span>
              </span>
              <span className="text-fg-muted">
                {s.kind === "report" ? "Report card" : `Attendance${s.subject ? `: ${s.subject}` : ""}`} · Year {s.year_level} / Semester {s.semester} · to {s.sent_to}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Attendance at the old campus of a student who moved this semester, shown apart from the subjects above. */
function BeforeTransferTable({ card }: { card: ReportCardData }) {
  return (
    <section className="p-4">
      <h3 className="text-sm font-semibold">Before moving campus</h3>
      <p className="mt-0.5 mb-3 text-sm text-fg-muted">
        {card.subjects.length === 0 && "Not in a class at the new campus yet. "}
        Attendance at the old campus. Absences of the same subject count in the warnings of the new class; the score does not change.
      </p>
      <ul className="divide-y divide-border rounded-xl border border-border">
        {card.before_transfer.map((c) => (
          <li key={c.class_id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2.5 text-sm">
            <span>
              <span className="font-medium">{c.subject}</span>
              <span className="block text-xs text-fg-muted">
                {c.campus?.name_en} · until {dayText(c.left_on)}
              </span>
            </span>
            <span className="tabular-nums text-fg-muted">
              {c.totals.present} present · {c.totals.late} late · {c.totals.excused} with permission · {c.totals.unexcused} without permission
              {c.absences > 0 && <span className="block text-xs sm:text-right">{c.counted ? "Absences counted in the new class" : "Absences not counted: no such subject at the new campus"}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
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
            <th className={cn(th, "sticky left-0 z-10 bg-surface text-left sm:min-w-52")}>Subject</th>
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
              <td className="sticky left-0 z-10 border-b border-border bg-surface px-2.5 py-2.5 max-sm:max-w-36">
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
                  {[s.remark, s.attendance_remark, s.absences_before > 0 && `${s.absences} absences, ${s.absences_before} at the old campus`].filter(Boolean).join(" · ")}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
