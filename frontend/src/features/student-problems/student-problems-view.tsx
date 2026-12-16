"use client";

import { useState, type FormEvent } from "react";
import { CircleCheck, Icon, MessageSquareWarning, Pencil, Plus, RotateCcw, Trash, Upload } from "@/components/icons";
import {
  Badge,
  Button,
  Card,
  ConfirmationDialog,
  EmptyState,
  ErrorState,
  Modal,
  PageContainer,
  PageHeader,
  Pagination,
  RowActions,
  SearchInput,
  Skeleton,
  useToast,
} from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { SegmentedTabs } from "@/features/exams/ui";
import { SheetImportModal } from "@/features/students/sheet-import-modal";
import { Textarea } from "@/features/students/shared";
import { StudentLine, StudentPicker, type StudentBrief } from "@/features/students/student-picker";
import { problemsApi, type ProblemState, type StudentProblem } from "./api";

const PAGE_SIZE = 20;

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const formatDate = (iso: string | null) => (iso ? dateFormat.format(new Date(iso)) : "");

export function StudentProblemsView() {
  const { can } = useAuth();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [state, setState] = useState<ProblemState>("open");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<StudentProblem | "new" | null>(null);
  const [deleting, setDeleting] = useState<StudentProblem | null>(null);
  const [toggling, setToggling] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);

  const query = { search, state, page, per_page: PAGE_SIZE };
  const { data, loading, error, refetch } = useRequest((signal) => problemsApi.list(query, signal), query);

  const toggleSolved = async (problem: StudentProblem) => {
    if (!problem.student || toggling) return;
    setToggling(problem.id);
    try {
      await problemsApi.update(problem.student.id, problem.id, { solved: !problem.solved });
      toast.success(problem.solved ? "Opened again" : "Marked as solved", { description: problem.student.name_en });
      refetch();
    } catch (err) {
      toast.error("Could not change it", { description: getErrorMessage(err) });
    } finally {
      setToggling(null);
    }
  };

  const rows = data?.data;

  return (
    <PageContainer>
      <PageHeader
        eyebrow={<Badge tone="neutral">Not counted in official reports</Badge>}
        title="Student's Problem"
        description="Notes about a student's case that needs following up. Tick Solved when it is done."
        actions={
          can("student-problems.create") && (
            <>
              <Button variant="outline" leftIcon={Upload} onClick={() => setImporting(true)}>
                Import Excel
              </Button>
              <Button leftIcon={Plus} onClick={() => setEditing("new")}>
                Add problem
              </Button>
            </>
          )
        }
      />

      <Card flush>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput
            className="sm:max-w-xs"
            placeholder="Search ID or name…"
            loading={loading && !!search}
            onSearch={(value) => {
              setSearch(value);
              setPage(1);
            }}
          />
          <SegmentedTabs
            items={[
              { id: "open" as const, label: "Open" },
              { id: "solved" as const, label: "Solved" },
              { id: "all" as const, label: "All" },
            ]}
            value={state}
            onChange={(value) => {
              setState(value);
              setPage(1);
            }}
          />
        </div>

        {loading && !rows && (
          <div className="flex flex-col gap-3 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-20" />
            ))}
          </div>
        )}
        {!!error && !rows && <ErrorState compact error={error} onRetry={refetch} className="p-6" />}
        {rows?.length === 0 && (
          <EmptyState
            compact
            icon={state === "open" ? CircleCheck : MessageSquareWarning}
            title={search ? "No matching problems" : state === "open" ? "No open problems" : "Nothing here yet"}
            description={search ? `Nothing matches “${search}”.` : state === "open" ? "Every recorded problem is solved." : undefined}
            className="py-10"
          />
        )}

        {rows && rows.length > 0 && (
          <ul className={cn("divide-y divide-border transition-opacity", loading && "opacity-60")}>
            {rows.map((problem) => (
              <li key={problem.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {problem.student && <StudentLine student={problem.student} />}
                  </div>
                  <p className="mt-2.5 whitespace-pre-line rounded-lg bg-surface-muted px-3 py-2 text-sm leading-relaxed">{problem.note}</p>
                  <p className="mt-2 text-xs text-fg-muted">
                    Added {formatDate(problem.created_at)}
                    {problem.created_by && ` by ${problem.created_by}`}
                    {problem.solved && ` · Solved ${formatDate(problem.solved_at)}${problem.solved_by ? ` by ${problem.solved_by}` : ""}`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end">
                  {can("student-problems.update") ? (
                    <Button
                      size="sm"
                      variant={problem.solved ? "outline" : "secondary"}
                      leftIcon={problem.solved ? RotateCcw : CircleCheck}
                      loading={toggling === problem.id}
                      disabled={toggling !== null}
                      onClick={() => void toggleSolved(problem)}
                    >
                      {problem.solved ? "Open again" : "Mark solved"}
                    </Button>
                  ) : (
                    <Badge tone={problem.solved ? "success" : "warning"} dot>
                      {problem.solved ? "Solved" : "Open"}
                    </Badge>
                  )}
                  {can("student-problems.update") && (
                    <Badge tone={problem.solved ? "success" : "warning"} dot className="hidden sm:inline-flex">
                      {problem.solved ? "Solved" : "Open"}
                    </Badge>
                  )}
                  <RowActions
                    subject={problem.student?.name_en ?? "problem"}
                    actions={[
                      { id: "edit", label: "Edit note", icon: Pencil, hidden: !can("student-problems.update"), onSelect: () => setEditing(problem) },
                      { id: "delete", label: "Delete", icon: Trash, danger: true, hidden: !can("student-problems.delete"), onSelect: () => setDeleting(problem) },
                    ]}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="border-t border-border px-4 py-3">
          <Pagination
            page={page}
            pageCount={data?.meta.last_page ?? 1}
            total={data?.meta.total}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
            disabled={loading}
          />
        </div>
      </Card>

      {importing && (
        <SheetImportModal
          title="Import Student's Problem"
          sheetName="Student's Problem"
          description="Each row becomes one open problem. Its note lists the semesters marked Other, then the row's note."
          addedLabel="added (problems)"
          unit="problems"
          upload={problemsApi.import}
          onClose={() => setImporting(false)}
          onImported={refetch}
          options={
            <p className="text-xs text-fg-muted">
              The student must already be registered. Rows for students not found are rejected: download them to check. Importing the same file twice adds nothing new.
            </p>
          }
        />
      )}

      {editing && (
        <ProblemFormModal
          problem={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved, isNew) => {
            setEditing(null);
            toast.success(isNew ? "Problem added" : "Note updated", { description: saved.student?.name_en });
            refetch();
          }}
        />
      )}

      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting?.student) return;
          await problemsApi.remove(deleting.student.id, deleting.id);
          toast.success("Problem deleted", { description: deleting.student.name_en });
          refetch();
        }}
        title="Delete this problem?"
        description={deleting ? `The note for ${deleting.student?.name_en ?? "this student"} will be removed. To keep it as history, mark it solved instead.` : undefined}
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        tone="danger"
      />
    </PageContainer>
  );
}

function ProblemFormModal({
  problem,
  onClose,
  onSaved,
}: {
  problem: StudentProblem | null;
  onClose: () => void;
  onSaved: (problem: StudentProblem, isNew: boolean) => void;
}) {
  const [student, setStudent] = useState<StudentBrief | null>(problem?.student ?? null);
  const [note, setNote] = useState(problem?.note ?? "");
  const [errors, setErrors] = useState<{ student?: string; note?: string }>({});

  const { run, pending, error } = useAsyncAction(
    async (studentId: number) => {
      const res = problem ? await problemsApi.update(studentId, problem.id, { note: note.trim() }) : await problemsApi.create(studentId, note.trim());
      // The single-problem response has no student; keep the one picked here for the toast.
      return { ...res.data, student: res.data.student ?? student ?? undefined };
    },
    {
      onSuccess: (saved) => onSaved(saved, !problem),
      onError: (err) => err instanceof ApiError && err.isValidation && setErrors({ note: err.fieldError("note") }),
    },
  );

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next: typeof errors = {};
    if (!student) next.student = "Pick a student first.";
    if (!note.trim()) next.note = "Write what the problem is.";
    setErrors(next);
    if (student && !next.note) void run(student.id);
  };

  const formError = error && !(error instanceof ApiError && error.isValidation) ? getErrorMessage(error) : null;

  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!pending}
      title={problem ? "Edit note" : "Add problem"}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="problem-form" loading={pending} loadingText="Saving…">
            {problem ? "Save changes" : "Add problem"}
          </Button>
        </>
      }
    >
      <form id="problem-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && (
          <p role="alert" className="flex items-center gap-2 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            <Icon icon={MessageSquareWarning} size={16} />
            {formError}
          </p>
        )}
        <StudentPicker value={student} onChange={setStudent} error={errors.student} disabled={pending || !!problem} />
        <Textarea
          id="problem-note"
          label="Note"
          required
          rows={5}
          maxLength={2000}
          placeholder="e.g. Paid twice, waiting for refund. / Changed major, waiting for approval."
          value={note}
          onChange={(e) => setNote(e.target.value)}
          error={errors.note}
          disabled={pending}
        />
      </form>
    </Modal>
  );
}
