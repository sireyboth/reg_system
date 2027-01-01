"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ClipboardList, History, RefreshCw } from "@/components/icons";
import { Badge, Button, Card, EmptyState, ErrorState, Input, Modal, Skeleton, useToast, type BadgeTone } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { studentsApi, type ScoreRowInput, type ScoreSubject, type SemesterScores, type StudentDetail, type Totals } from "./api";
import { ChoiceSelect, formatDate } from "./shared";

/** What the registrar has typed for one subject. Letter and grade point are never typed: the server calculates them. */
type Draft = { score: string; code: string; credits: string };

const EMPTY: Draft = { score: "", code: "", credits: "" };

const fmt = (n: number | null | undefined, digits = 2) => (n === null || n === undefined ? "—" : n.toFixed(digits));

const STATUS_TONE: Record<string, BadgeTone> = { passed: "success", satisfied: "success", failed: "danger", open: "warning", other: "neutral", none: "neutral" };

/** Semester number of the student's current placement (Y2S1 = 3), or 1. */
function startSemester(student: StudentDetail): number {
  const n = student.current_year_level ? (student.current_year_level - 1) * 2 + (student.current_semester ?? 1) : 1;
  return Math.min(Math.max(n, 1), 8);
}

function draftOf(subject: ScoreSubject): Draft {
  const r = subject.result;
  if (!r) return EMPTY;
  return { score: r.score === null ? "" : String(r.score), code: r.special_code ?? "", credits: r.credits === null ? "" : String(r.credits) };
}

/** A draft as the API wants it, or null for a blank row. */
function rowOf(subject: ScoreSubject, d: Draft): ScoreRowInput {
  const score = d.score.trim().replace(",", ".");
  return {
    subject_id: subject.id,
    score: score === "" ? null : Number(score),
    special_code: d.code || null,
    credits: subject.is_special && d.credits.trim() !== "" ? Number(d.credits.replace(",", ".")) : null,
  };
}

export function ScoresTab({ student, onChanged }: { student: StudentDetail; onChanged: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const canEdit = can("students.update");
  const [semester, setSemester] = useState(() => startSemester(student));
  const request = useRequest((signal) => studentsApi.scores(student.id, semester, signal), [student.id, semester]);
  const { error, loading, refetch } = request;
  // Saving or retaking returns the fresh semester, shown straight away instead of reloading.
  const [saved, setSaved] = useState<SemesterScores | null>(null);
  const data = saved?.semester_no === semester ? saved : request.data;

  // Only what the registrar changed; everything else shows the stored result.
  const [edits, setEdits] = useState<Record<number, Draft>>({});
  const [preview, setPreview] = useState<{ semester: Totals; cumulative: Totals; letters: Record<number, { letter: string | null; grade_point: number | null }> } | null>(null);
  const [pasting, setPasting] = useState(false);
  const [retaking, setRetaking] = useState<ScoreSubject | null>(null);
  const [history, setHistory] = useState<ScoreSubject | null>(null);

  const subjects = useMemo(() => data?.subjects ?? [], [data]);
  const drafts = useMemo(() => Object.fromEntries(subjects.map((x) => [x.id, edits[x.id] ?? draftOf(x)])), [subjects, edits]);
  const dirty = useMemo(() => subjects.some((x) => JSON.stringify(drafts[x.id]) !== JSON.stringify(draftOf(x))), [subjects, drafts]);
  const rows = useMemo(() => subjects.map((s) => rowOf(s, drafts[s.id] ?? EMPTY)), [subjects, drafts]);
  const hasBadNumber = rows.some((r) => r.score !== null && (!Number.isFinite(r.score) || r.score < 0 || r.score > 100));

  // Totals update while typing, so they can be compared with the source before saving.
  useEffect(() => {
    if (!dirty || hasBadNumber || !subjects.length) return;
    const timer = setTimeout(() => {
      studentsApi
        .previewScores(student.id, semester, rows)
        .then((r) =>
          setPreview({
            semester: r.semester,
            cumulative: r.cumulative,
            letters: Object.fromEntries(r.rows.map((x: { subject_id: number; letter: string | null; grade_point: number | null }) => [x.subject_id, { letter: x.letter, grade_point: x.grade_point }])),
          }),
        )
        .catch(() => setPreview(null)); // validation errors are shown when saving
    }, 400);
    return () => clearTimeout(timer);
  }, [rows, dirty, hasBadNumber, student.id, semester, subjects.length]);

  const save = useAsyncAction(() => studentsApi.saveScores(student.id, semester, rows), {
    onSuccess: (fresh) => {
      toast.success("Scores saved");
      setSaved(fresh);
      setEdits({});
      setPreview(null);
      onChanged();
    },
  });

  const setDraft = (id: number, patch: Partial<Draft>) => setEdits((d) => ({ ...d, [id]: { ...(drafts[id] ?? EMPTY), ...patch } }));
  const changeSemester = (n: number) => {
    setSemester(n);
    setEdits({});
    setPreview(null);
  };
  const summary = data?.summary;
  const stored = summary?.semesters.find((s) => s.semester_no === semester);
  const shownSemester = dirty && preview ? preview.semester : stored;
  const shownCumulative = dirty && preview ? preview.cumulative : summary?.cumulative;
  const saveError = save.error instanceof ApiError && save.error.isValidation ? Object.values(save.error.errors).flat()[0] : save.error ? getErrorMessage(save.error) : null;

  if (error) return <div className="pt-4"><ErrorState error={error} onRetry={refetch} /></div>;

  return (
    <div className="flex flex-col gap-5 pt-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label={`GPA ${data ? `· ${data.semesters.find((s) => s.semester_no === semester)?.label ?? ""}` : ""}`} value={fmt(shownSemester?.gpa)} />
        <Stat label="Cumulative GPA" value={fmt(shownCumulative?.gpa)} />
        <Stat label="Credits completed" value={fmt(shownCumulative?.credits_completed)} />
        <Stat label="Scored through" value={summary?.scored_through ? `Semester ${summary.scored_through}` : "—"} hint={summary ? "Passed, or still open (IP, WP, W, I)" : undefined} />
        <Stat label="Paid through" value={summary?.paid_through ? `Semester ${summary.paid_through}` : "—"} hint="From the semester paid ticks" />
      </div>

      <Card
        flush
        title="Scores"
        description="Type a score (0–100) or choose a special code. Letter and grade point are calculated."
        actions={
          <div className="flex items-center gap-2">
            {canEdit && subjects.length > 0 && (
              <Button size="sm" variant="outline" leftIcon={ClipboardList} onClick={() => setPasting(true)}>
                Paste scores
              </Button>
            )}
            <ChoiceSelect
              aria-label="Semester"
              required
              className="w-28"
              value={String(semester)}
              onChange={(v) => changeSemester(Number(v))}
              options={(data?.semesters ?? []).map((s) => ({ value: String(s.semester_no), label: s.label }))}
            />
          </div>
        }
      >
        {loading && !data ? (
          <div className="flex flex-col gap-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
        ) : subjects.length === 0 ? (
          <EmptyState
            compact
            icon={ClipboardList}
            title="No subjects for this semester"
            description={`Set up the subjects of ${student.major?.name_en ?? "this major"} (${student.degree_type?.name_en ?? "degree"}) in Academic Setup → Subjects.`}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="dt-stack w-full text-sm sm:min-w-[720px]">
              <thead className="bg-surface-muted text-left text-xs text-fg-muted">
                <tr>
                  <th data-plain className="w-10 px-3 py-2 font-medium">#</th>
                  <th data-plain className="px-3 py-2 font-medium">Subject</th>
                  <th data-plain className="w-20 px-3 py-2 text-right font-medium">Credits</th>
                  <th data-plain className="w-28 px-3 py-2 font-medium">Score</th>
                  <th data-plain className="w-32 px-3 py-2 font-medium">Or code</th>
                  <th data-plain className="w-16 px-3 py-2 font-medium">Letter</th>
                  <th data-plain className="w-16 px-3 py-2 text-right font-medium">Points</th>
                  <th data-plain className="w-24 px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {subjects.map((s, i) => (
                  <ScoreRow
                    key={s.id}
                    index={i + 1}
                    subject={s}
                    draft={drafts[s.id] ?? EMPTY}
                    codes={data?.special_codes ?? []}
                    readOnly={!canEdit}
                    live={dirty ? preview?.letters[s.id] : undefined}
                    onChange={(patch) => setDraft(s.id, patch)}
                    onRetake={() => setRetaking(s)}
                    onHistory={() => setHistory(s)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        {subjects.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-surface-muted/50 px-4 py-3">
            <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <Total label="Total score" value={fmt(shownSemester?.total_score)} />
              <Total label="Average" value={fmt(shownSemester?.average_score)} />
              <Total label="Credits completed" value={fmt(shownSemester?.credits_completed)} />
              <Total label="Semester GPA" value={fmt(shownSemester?.gpa)} />
              {dirty && <Badge tone="warning">Not saved yet</Badge>}
            </dl>
            {canEdit && (
              <div className="flex items-center gap-2">
                {dirty && (
                  <Button variant="outline" onClick={() => setEdits({})} disabled={save.pending}>
                    Discard
                  </Button>
                )}
                <Button onClick={() => void save.run()} loading={save.pending} loadingText="Saving…" disabled={!dirty || hasBadNumber}>
                  Save scores
                </Button>
              </div>
            )}
          </div>
        )}
        {(saveError || hasBadNumber) && (
          <p role="alert" className="border-t border-border bg-danger-soft px-4 py-2 text-sm text-danger-soft-fg">
            {hasBadNumber ? "A score must be a number from 0 to 100." : saveError}
          </p>
        )}
      </Card>

      {pasting && data && (
        <PasteModal
          subjects={data.subjects}
          codes={data.special_codes}
          onClose={() => setPasting(false)}
          onApply={(parsed) => {
            setEdits((d) => ({ ...d, ...parsed }));
            setPasting(false);
          }}
        />
      )}
      {retaking && (
        <RetakeModal
          studentId={student.id}
          subject={retaking}
          codes={data?.special_codes ?? []}
          onClose={() => setRetaking(null)}
          onSaved={(fresh) => {
            setRetaking(null);
            toast.success("Retake saved", { description: retaking.code });
            setSaved(fresh);
            setEdits({});
            onChanged();
          }}
        />
      )}
      {history && <HistoryModal subject={history} onClose={() => setHistory(null)} />}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <p className="text-[13px] text-fg-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold leading-none tracking-tight tabular-nums">{value}</p>
      {hint && <p className="mt-1.5 text-xs text-fg-subtle">{hint}</p>}
    </div>
  );
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function ScoreRow({
  index,
  subject,
  draft,
  codes,
  readOnly,
  live,
  onChange,
  onRetake,
  onHistory,
}: {
  index: number;
  subject: ScoreSubject;
  draft: Draft;
  codes: string[];
  readOnly: boolean;
  /** Letter / points of the typed (unsaved) values, from the preview. */
  live?: { letter: string | null; grade_point: number | null };
  onChange: (patch: Partial<Draft>) => void;
  onRetake: () => void;
  onHistory: () => void;
}) {
  const r = subject.result;
  const typed = draft.score.trim() !== "" || draft.code !== "";
  const letter = live ? live.letter : r?.letter;
  const points = live ? live.grade_point : r?.grade_point;
  const failed = r?.status === "failed";
  const credits = subject.is_special ? (draft.credits || "—") : String(subject.credits);

  return (
    <tr className={cn("border-t border-border align-middle", failed && !typed && "bg-danger-soft/30")}>
      <td className="dt-skip px-3 py-2 tabular-nums text-fg-muted">{index}</td>
      <td className="px-3 py-2">
        <p className="font-medium">
          {subject.name_en} {subject.is_special && <Badge tone="warning">Special</Badge>}
        </p>
        <p className="text-xs text-fg-muted">
          <span className="font-mono">{subject.code}</span>
          {subject.name_kh ? ` · ${subject.name_kh}` : ""}
        </p>
      </td>
      <td data-label="Credits" className="px-3 py-2 text-right tabular-nums">
        {subject.is_special && !readOnly ? (
          <input
            aria-label={`Credits for ${subject.code}`}
            inputMode="decimal"
            value={draft.credits}
            onChange={(e) => onChange({ credits: e.target.value })}
            className="h-9 w-16 rounded-md border border-border bg-surface px-2 text-right text-sm"
            placeholder="0"
          />
        ) : (
          credits
        )}
      </td>
      <td data-label="Score" className="px-3 py-2">
        <input
          aria-label={`Score for ${subject.code}`}
          inputMode="decimal"
          disabled={readOnly}
          value={draft.score}
          onChange={(e) => onChange({ score: e.target.value, code: e.target.value.trim() ? "" : draft.code })}
          className="h-9 w-24 rounded-md border border-border bg-surface px-2 text-sm tabular-nums disabled:bg-surface-muted"
          placeholder="0–100"
        />
      </td>
      <td data-label="Or code" className="px-3 py-2">
        <ChoiceSelect
          aria-label={`Special code for ${subject.code}`}
          value={draft.code}
          disabled={readOnly}
          emptyLabel="—"
          onChange={(v) => onChange({ code: v, score: v ? "" : draft.score })}
          options={codes.map((c) => ({ value: c, label: c }))}
        />
      </td>
      <td data-label="Letter" className="px-3 py-2">{letter ? <Badge tone={STATUS_TONE[live ? "none" : (r?.status ?? "none")]}>{letter}</Badge> : <span className="text-fg-subtle">—</span>}</td>
      <td data-label="Points" className="px-3 py-2 text-right tabular-nums">{fmt(points)}</td>
      <td data-actions className="px-3 py-2">
        <div className="flex justify-end gap-1">
          {subject.attempts.length > 1 && (
            <Button size="sm" variant="ghost" leftIcon={History} onClick={onHistory} aria-label={`History of ${subject.code}`}>
              {subject.attempts.length}
            </Button>
          )}
          {!readOnly && subject.can_retake && (
            <Button size="sm" variant="outline" leftIcon={RefreshCw} onClick={onRetake}>
              Retake
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
}

/** Parses a pasted column: one value per line, in subject order. A number is a score, a known word a special code. */
function PasteModal({
  subjects,
  codes,
  onClose,
  onApply,
}: {
  subjects: ScoreSubject[];
  codes: string[];
  onClose: () => void;
  onApply: (drafts: Record<number, Draft>) => void;
}) {
  const [text, setText] = useState("");

  const parsed = useMemo(() => {
    // Copying a column from a sheet gives lines; a trailing empty line is just the end of the copy.
    const lines = text.replace(/\r/g, "").split("\n");
    while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
    return lines.map((line) => {
      const value = (line.split("\t")[0] ?? "").trim();
      if (value === "") return { raw: "", draft: EMPTY, error: null as string | null };
      const code = codes.find((c) => c === value.toUpperCase());
      if (code) return { raw: value, draft: { ...EMPTY, code }, error: null };
      const n = Number(value.replace(",", "."));
      if (!Number.isFinite(n) || n < 0 || n > 100) return { raw: value, draft: EMPTY, error: "Not a score (0–100) or code" };
      return { raw: value, draft: { ...EMPTY, score: String(n) }, error: null };
    });
  }, [text, codes]);

  const errors = parsed.filter((p) => p.error).length;
  const mismatch = parsed.length > 0 && parsed.length !== subjects.length;

  return (
    <Modal
      open
      size="lg"
      title="Paste scores"
      description="Paste one column of scores, first subject first."
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={parsed.length === 0 || errors > 0 || parsed.length > subjects.length}
            onClick={() => onApply(Object.fromEntries(subjects.map((s, i) => [s.id, parsed[i]?.draft ?? EMPTY]).filter((_, i) => i < parsed.length)))}
          >
            Fill the grid
          </Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="paste-scores" className="text-[13px] font-semibold">
            Scores (one per line)
          </label>
          <textarea
            id="paste-scores"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={Math.min(Math.max(subjects.length, 6), 14)}
            className="w-full rounded-lg border border-border bg-surface p-2 font-mono text-sm"
            placeholder={"85\n72.5\nIP\n…"}
          />
          <p className={cn("text-xs", mismatch ? "text-warning" : "text-fg-muted")}>
            {parsed.length} line{parsed.length === 1 ? "" : "s"} for {subjects.length} subject{subjects.length === 1 ? "" : "s"}.
            {parsed.length > subjects.length && " Too many lines: remove the extra ones."}
            {parsed.length > 0 && parsed.length < subjects.length && " The remaining subjects are left as they are."}
          </p>
        </div>
        <ol className="max-h-72 overflow-auto rounded-lg border border-border text-sm">
          {subjects.map((s, i) => {
            const p = parsed[i];
            return (
              <li key={s.id} className="flex items-center justify-between gap-3 border-b border-border px-3 py-1.5 last:border-b-0">
                <span className="min-w-0 truncate">
                  <span className="mr-2 tabular-nums text-fg-muted">{i + 1}</span>
                  {s.code} · {s.name_en}
                </span>
                {p ? (
                  p.error ? <span className="shrink-0 text-xs text-danger">{p.raw}: {p.error}</span> : <span className="shrink-0 font-medium tabular-nums">{p.raw || "blank"}</span>
                ) : (
                  <span className="text-fg-subtle">—</span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </Modal>
  );
}

function RetakeModal({
  studentId,
  subject,
  codes,
  onClose,
  onSaved,
}: {
  studentId: number;
  subject: ScoreSubject;
  codes: string[];
  onClose: () => void;
  onSaved: (fresh: SemesterScores) => void;
}) {
  const [draft, setDraft] = useState<Draft>({ ...EMPTY, credits: subject.result?.credits === null || subject.result?.credits === undefined ? "" : String(subject.result.credits) });
  const { run, pending, error } = useAsyncAction(
    () => {
      const row = rowOf(subject, draft);
      return studentsApi.retakeScore(studentId, row);
    },
    { onSuccess: onSaved },
  );
  const fieldError = (k: string) => (error instanceof ApiError ? error.fieldError(k) : undefined);
  const message = error ? (fieldError("subject_id") ?? fieldError("score") ?? fieldError("special_code") ?? getErrorMessage(error)) : null;
  const last = subject.result;

  return (
    <Modal
      open
      title={`Retake ${subject.code}`}
      description={`${subject.name_en}. The new result replaces the failed one in the grade; the earlier attempts stay in the history.`}
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={() => void run()} loading={pending} loadingText="Saving…" disabled={!draft.score.trim() && !draft.code}>
            Save retake
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {message && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">{message}</p>}
        {last && (
          <p className="text-sm text-fg-muted">
            Attempt {last.attempt_no}: <span className="font-medium text-fg">{last.score ?? last.special_code}</span> ({last.letter})
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="New score" inputMode="decimal" placeholder="0–100" value={draft.score} onChange={(e) => setDraft((d) => ({ ...d, score: e.target.value, code: e.target.value.trim() ? "" : d.code }))} />
          <ChoiceSelect label="Or special code" value={draft.code} emptyLabel="—" onChange={(v) => setDraft((d) => ({ ...d, code: v, score: v ? "" : d.score }))} options={codes.map((c) => ({ value: c, label: c }))} />
          {subject.is_special && (
            <Input label="Credits" inputMode="decimal" value={draft.credits} onChange={(e) => setDraft((d) => ({ ...d, credits: e.target.value }))} />
          )}
        </div>
      </div>
    </Modal>
  );
}

function HistoryModal({ subject, onClose }: { subject: ScoreSubject; onClose: () => void }) {
  const latest = subject.attempts.at(-1)?.attempt_no;
  return (
    <Modal open title={`Attempts · ${subject.code}`} description={subject.name_en} onClose={onClose} footer={<Button onClick={onClose}>Close</Button>}>
      <ol className="flex flex-col divide-y divide-border rounded-lg border border-border text-sm">
        {subject.attempts.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
            <span className="w-20 text-fg-muted">Attempt {a.attempt_no}</span>
            <span className="w-14 font-medium tabular-nums">{a.score ?? a.special_code}</span>
            <Badge tone={STATUS_TONE[a.status]}>{a.letter}</Badge>
            <span className="tabular-nums text-fg-muted">{fmt(a.grade_point)} pts</span>
            {a.attempt_no === latest ? <Badge tone="primary">Counts</Badge> : <span className="text-xs text-fg-subtle">history</span>}
            <span className="ml-auto text-xs text-fg-subtle">{formatDate(a.updated_at, true)}</span>
          </li>
        ))}
      </ol>
    </Modal>
  );
}

export type { SemesterScores };
