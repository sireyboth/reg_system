"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, Plus, Trash } from "@/components/icons";
import {
  Button,
  Card,
  ConfirmationDialog,
  DataTable,
  EmptyState,
  PageContainer,
  PageHeader,
  RowActions,
  useToast,
  type DataTableColumn,
} from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { examsApi, type ExamPeriodSummary } from "./api";
import { PeriodFormModal } from "./period-form-modal";
import { formatRange, StatusBadge } from "./shared";

export function ExamPeriodsView() {
  const { can } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<ExamPeriodSummary | null>(null);
  const { data, loading, error, refetch } = useRequest((signal) => examsApi.periods(signal), "periods");

  const columns: DataTableColumn<ExamPeriodSummary>[] = [
    {
      key: "title",
      header: "Exam",
      cell: (p) => (
        <Link href={`/exams/${p.id}`} onClick={(e) => e.stopPropagation()} className="block rounded-sm hover:underline focus-visible:outline-2">
          <span className="font-medium">{p.title}</span>
          {p.term_title && <span className="block text-xs text-fg-muted">{p.term_title}</span>}
        </Link>
      ),
    },
    { key: "campus", header: "Campus", hideBelow: "md", cell: (p) => (p.campus ? p.campus.name_en : <span className="text-fg-muted">Not set</span>) },
    { key: "dates", header: "Dates", hideBelow: "md", cell: (p) => <span className="whitespace-nowrap">{formatRange(p.start_date, p.end_date)}</span> },
    { key: "students", header: "Students", align: "right", cell: (p) => <span className="tabular-nums">{p.candidates_count}</span> },
    {
      key: "paid",
      header: "Paid subjects",
      align: "right",
      hideBelow: "md",
      cell: (p) => (
        <span className="tabular-nums">
          {p.paid_count} <span className="text-fg-muted">/ {p.registrations_count}</span>
        </span>
      ),
    },
    { key: "status", header: "Status", cell: (p) => <StatusBadge status={p.status} /> },
    ...(can("exam-periods.delete")
      ? [
          {
            key: "actions",
            header: <span className="sr-only">Actions</span>,
            align: "right" as const,
            cell: (p: ExamPeriodSummary) => (
              // Keep the row's "open" click from firing when Delete is pressed.
              <div onClick={(e) => e.stopPropagation()}>
                <RowActions
                  subject={p.title}
                  actions={[{ id: "delete", label: "Delete", icon: Trash, danger: true, hidden: p.status !== "draft", onSelect: () => setDeleting(p) }]}
                />
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Exam Periods"
        description="Each retake exam has its own import, payments, schedule and roster."
        actions={
          can("exam-periods.create") && (
            <Button leftIcon={Plus} onClick={() => setCreating(true)}>
              New exam period
            </Button>
          )
        }
      />
      <Card flush>
        <DataTable
          caption="Exam periods"
          columns={columns}
          rows={data ?? []}
          getRowId={(p) => p.id}
          onRowClick={(p) => router.push(`/exams/${p.id}`)}
          loading={loading}
          error={error}
          onRetry={refetch}
          empty={
            <EmptyState
              icon={CalendarDays}
              title="No exam periods yet"
              description="Create one for each retake exam, then import its student file."
              action={can("exam-periods.create") ? <Button leftIcon={Plus} onClick={() => setCreating(true)}>New exam period</Button> : undefined}
            />
          }
        />
      </Card>

      {creating && (
        <PeriodFormModal
          period={null}
          onClose={() => setCreating(false)}
          onSaved={(p) => {
            toast.success("Exam period created");
            router.push(`/exams/${p.id}`);
          }}
        />
      )}
      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await examsApi.deletePeriod(deleting.id);
            toast.success("Deleted", { description: deleting.title });
            refetch();
          } catch (err) {
            toast.error("Cannot delete", { description: getErrorMessage(err) });
          }
        }}
        title={`Delete ${deleting?.title ?? ""}?`}
        description="Its imported students, payments and schedule are deleted too. This cannot be undone."
        confirmLabel="Delete"
        tone="danger"
      />
    </PageContainer>
  );
}
