"use client";

import { useState } from "react";
import { ArrowRight, ChevronsRight, CircleCheck, Info, Users, UserX } from "@/components/icons";
import { Badge, Button, Card, ConfirmationDialog, DataTable, EmptyState, Input, PageContainer, Select, useToast, type DataTableColumn } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api";
import { useAuth } from "@/providers/auth-provider";
import { Callout, ExamHero, StatCard } from "@/features/exams/ui";
import { codeOptions, optionName, StatusBadge, toOptions, useLookups } from "@/features/students/shared";
import { studentMovesApi, type MoveCandidate, type MoveFrom, type MoveResult, type SkipReason } from "./api";

const ANY = "any";
/** New semesters start Unpaid (still Active) until the student pays; staff then mark them Active on the profile. */
const DEFAULT_STATUS = "unpaid";

const label = (year: number, semester: number) => `Y${year}S${semester}`;

/** The semester after Y{year}S{semester}: next semester, or semester 1 of the next year. */
function nextSemester(year: number, semester: number, perYear: number, maxYear: number) {
  if (semester < perYear) return { year, semester: semester + 1 };
  return year < maxYear ? { year: year + 1, semester: 1 } : null;
}

/** "2026-12-18T09:30" in local time, for a datetime-local input. */
function nowLocal() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

export function StudentMovesView() {
  const { can } = useAuth();
  const toast = useToast();
  const lookups = useLookups();
  const L = lookups.data;
  const perYear = L?.semesters_per_year ?? 2;
  const maxYear = L?.max_year_level ?? 5;

  // ---- Who moves ----
  const [campusId, setCampusId] = useState(ANY);
  const [batchId, setBatchId] = useState("");
  const [year, setYear] = useState("");
  const [semester, setSemester] = useState("");
  const [majorId, setMajorId] = useState(ANY);
  const [shiftId, setShiftId] = useState(ANY);

  // ---- Move to (the target follows the next semester until staff pick another one) ----
  const [target, setTarget] = useState<{ year: string; semester: string } | null>(null);
  const [status, setStatus] = useState(DEFAULT_STATUS);
  const [registeredAt, setRegisteredAt] = useState(nowLocal);

  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<(MoveResult & { summary: string }) | null>(null);

  const ready = !!(batchId && year && semester);
  const suggested = ready ? nextSemester(Number(year), Number(semester), perYear, maxYear) : null;
  const toYear = target?.year ?? (suggested ? String(suggested.year) : "");
  const toSemester = target?.semester ?? (suggested ? String(suggested.semester) : "");
  const forward = ready && !!toYear && !!toSemester && Number(toYear) * 10 + Number(toSemester) > Number(year) * 10 + Number(semester);

  const from: MoveFrom = {
    batch_id: Number(batchId),
    year_level: Number(year),
    semester: Number(semester),
    campus_id: campusId === ANY ? null : Number(campusId),
    major_id: majorId === ANY ? null : Number(majorId),
    shift_id: shiftId === ANY ? null : Number(shiftId),
  };
  const query = { ...from, to_year_level: Number(toYear), to_semester: Number(toSemester) };
  const preview = useRequest((signal) => studentMovesApi.preview(query, signal), query, { enabled: forward });

  // Everyone who can move starts ticked; staff untick exceptions. Kept per query, so a new filter
  // starts fresh without an effect.
  const queryKey = JSON.stringify(query);
  const [unticked, setUnticked] = useState<{ key: string; ids: Set<number> }>({ key: queryKey, ids: new Set() });
  const untickedIds = unticked.key === queryKey ? unticked.ids : new Set<number>();
  const rows = forward ? (preview.data?.students ?? []) : [];
  const movable = rows.filter((r) => r.skip_reason === null);
  const selected = new Set(movable.filter((r) => !untickedIds.has(r.id)).map((r) => r.id));
  const skippedCount = rows.length - movable.length;

  const fromChanged = (setter: (v: string) => void) => (value: string) => {
    setter(value);
    setTarget(null); // follow the new "next semester" again
    setResult(null);
  };

  const batchCode = L?.batches.find((b) => String(b.id) === batchId)?.code ?? "";
  const statusName = optionName(L, "term_status", status);
  const moveText = `${batchCode} from ${label(Number(year), Number(semester))} to ${label(Number(toYear), Number(toSemester))} as ${statusName}`;
  const summary = `${selected.size.toLocaleString()} student${selected.size === 1 ? "" : "s"} of ${moveText}`;

  const move = useAsyncAction(
    () => studentMovesApi.move(query, { status, registered_at: registeredAt, student_ids: [...selected] }),
    {
      onSuccess: (res) => {
        setConfirming(false);
        setResult({ ...res, summary: moveText });
        toast.success(`Moved ${res.moved.toLocaleString()} student${res.moved === 1 ? "" : "s"} to ${label(Number(toYear), Number(toSemester))}`);
        preview.refetch(); // moved students are no longer in this semester
      },
      onError: (err) => toast.error(getErrorMessage(err, "The students could not be moved.")),
    },
  );

  const skipText = (r: MoveCandidate) => skipLabel(r.skip_reason, label(Number(toYear), Number(toSemester)), optionName(L, "term_status", r.current_status));

  const columns: DataTableColumn<MoveCandidate>[] = [
    {
      key: "student",
      header: "Student", cardTitle: true,
      cell: (r) => (
        <div className="min-w-0">
          <p className="truncate font-medium">
            {r.name_en}
            {r.name_kh && <span className="ml-2 font-normal text-fg-muted">{r.name_kh}</span>}
          </p>
          <p className="font-mono text-xs tabular-nums text-fg-muted">{r.student_code}</p>
        </div>
      ),
    },
    { key: "major", header: "Major", hideBelow: "md", cell: (r) => <span className="text-sm">{r.major}</span> },
    { key: "shift", header: "Shift", hideBelow: "lg", cell: (r) => <span className="text-sm text-fg-muted">{r.shift}</span> },
    { key: "campus", header: "Campus", hideBelow: "lg", cell: (r) => <span className="text-sm text-fg-muted">{r.campus}</span> },
    {
      key: "status",
      header: `Now (${label(Number(year), Number(semester))})`,
      cell: (r) => <StatusBadge code={r.current_status} label={optionName(L, "term_status", r.current_status) || "No status"} />,
    },
    {
      key: "result",
      header: "Result",
      cell: (r) =>
        r.skip_reason ? (
          <Badge tone="neutral">{skipText(r)}</Badge>
        ) : selected.has(r.id) ? (
          <Badge tone="success" dot>
            Moves to {label(Number(toYear), Number(toSemester))}
          </Badge>
        ) : (
          <Badge tone="neutral">Unticked</Badge>
        ),
    },
  ];

  const yearOptions = range(maxYear).map((y) => ({ value: String(y), label: `Year ${y}` }));
  const semesterOptions = range(perYear).map((s) => ({ value: String(s), label: `Semester ${s}` }));
  const anyOf = (text: string) => [{ value: ANY, label: text }];

  return (
    <PageContainer>
      <ExamHero
        eyebrow={<Badge tone="primary">Student Management</Badge>}
        title="Move Students"
        chips={
          <span className="text-sm text-fg-muted">
            Move a whole batch to the next semester. Only a new semester is added: the batch and the earlier semesters never change.
          </span>
        }
      />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="1. Who to move" description="Students of this batch whose current semester is the one chosen.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Batch" required placeholder="Choose a batch" value={batchId} onValueChange={fromChanged(setBatchId)}
              options={(L?.batches ?? []).map((b) => ({ value: String(b.id), label: b.code || b.name_en }))} />
            <Select label="Campus" value={campusId} onValueChange={fromChanged(setCampusId)} options={[...anyOf("All my campuses"), ...toOptions(L?.campuses)]} />
            <Select label="Current year" required placeholder="Year" value={year} onValueChange={fromChanged(setYear)} options={yearOptions} />
            <Select label="Current semester" required placeholder="Semester" value={semester} onValueChange={fromChanged(setSemester)} options={semesterOptions} />
            <Select label="Major" value={majorId} onValueChange={fromChanged(setMajorId)} options={[...anyOf("All majors"), ...toOptions(L?.majors)]} />
            <Select label="Shift" value={shiftId} onValueChange={fromChanged(setShiftId)} options={[...anyOf("All shifts"), ...toOptions(L?.shifts)]} />
          </div>
        </Card>

        <Card title="2. Move to" description="Filled in with the next semester. New semesters normally start as Unpaid.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="To year" required placeholder="Year" value={toYear} disabled={!ready}
              onValueChange={(v) => setTarget({ year: v, semester: toSemester })} options={yearOptions} />
            <Select label="To semester" required placeholder="Semester" value={toSemester} disabled={!ready}
              onValueChange={(v) => setTarget({ year: toYear, semester: v })} options={semesterOptions}
              error={ready && toYear && toSemester && !forward ? "Choose a semester after the current one." : undefined} />
            <Select label="Status of the new semester" required value={status} onValueChange={setStatus} options={codeOptions(L, "term_status")}
              hint="Unpaid still counts as Active. Mark a student Active on their profile once they pay." />
            <Input label="Registered at" type="datetime-local" required value={registeredAt} onChange={(e) => setRegisteredAt(e.target.value)} />
          </div>
        </Card>
      </div>

      {result && (
        <Callout tone="success" icon={CircleCheck} title={`Moved ${result.moved.toLocaleString()} students`} className="mt-5">
          {result.summary}.
          {result.skipped.length > 0 && ` ${result.skipped.length} skipped (already moved, not studying or no longer in that semester).`}
        </Callout>
      )}

      {!ready ? (
        <Card className="mt-5">
          <EmptyState icon={ChevronsRight} title="Choose a batch, year and semester" description="The students who would move appear here before anything is saved." />
        </Card>
      ) : forward ? (
        <>
          <div className="mt-5 grid grid-cols-2 gap-3 max-sm:[&>:first-child]:col-span-2 sm:grid-cols-3 sm:gap-4">
            <StatCard icon={Users} tone="indigo" label={`In ${batchCode} ${label(Number(year), Number(semester))}`} value={rows.length} />
            <StatCard icon={ChevronsRight} tone="green" label={`Will move to ${label(Number(toYear), Number(toSemester))}`} value={selected.size} of={rows.length || undefined} />
            <StatCard icon={UserX} tone="orange" label="Skipped" value={skippedCount} hint="Not studying now, or already in that semester" />
          </div>

          <Card
            flush
            className="mt-5"
            title="Students"
            description="Everyone who can move is ticked. Untick a student to leave them where they are."
            actions={
              can("student-moves.create") && (
                <Button leftIcon={ArrowRight} disabled={selected.size === 0 || preview.loading} onClick={() => setConfirming(true)}>
                  Move {selected.size.toLocaleString()} student{selected.size === 1 ? "" : "s"}
                </Button>
              )
            }
          >
            <DataTable
              columns={columns}
              rows={preview.data ? rows : undefined}
              getRowId={(r) => r.id}
              loading={preview.loading}
              error={preview.error}
              onRetry={preview.refetch}
              selection={{
                selected,
                // Only students who can move can be ticked; the rest show why they stay.
                onChange: (update) => {
                  const next = update(selected);
                  setUnticked({ key: queryKey, ids: new Set(movable.filter((r) => !next.has(r.id)).map((r) => r.id)) });
                },
                rowLabel: (r) => r.name_en,
              }}
              empty={<EmptyState compact icon={Users} title="No students in this semester" description="Nobody of this batch is currently in that year and semester." />}
            />
          </Card>

          {!can("student-moves.create") && (
            <Callout tone="info" icon={Info} className="mt-5">
              You can see who would move. Moving students needs the &quot;Move Students: Create&quot; permission.
            </Callout>
          )}
        </>
      ) : null}

      <ConfirmationDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          await move.run();
        }}
        title="Move these students?"
        description={`${summary}. A new semester is added to each student's study history; nothing else changes.`}
        confirmLabel="Move students"
        pendingLabel="Moving…"
      />
    </PageContainer>
  );
}

function skipLabel(reason: SkipReason | null, target: string, statusName: string) {
  if (reason === "already") return `Already has ${target}`;
  if (reason === "not_active") return `Not studying${statusName ? ` (${statusName})` : ""}`;
  return "Not in this semester";
}
