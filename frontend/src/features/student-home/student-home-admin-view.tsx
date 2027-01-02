"use client";

import { useState } from "react";
import { Bell, ExternalLink, Pencil, Plus, Trash } from "@/components/icons";
import { Badge, Button, ButtonLink, Card, ConfirmationDialog, EmptyState, ErrorState, PageContainer, PageHeader, Pagination, RowActions, Skeleton, useToast, type BadgeTone } from "@/components/ui";
import { ExportButton } from "@/features/digital-docs/export-button";
import { SegmentedTabs } from "@/features/exams/ui";
import { formatDate } from "@/features/students/shared";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { studentHomeApi, type Notice, type NoticeState } from "./api";
import { NoticeModal } from "./notice-modal";
import { OfficePanel } from "./office-form";

const STATES: Record<NoticeState, { label: string; tone: BadgeTone }> = {
  showing: { label: "Showing now", tone: "success" },
  planned: { label: "Planned", tone: "info" },
  ended: { label: "Ended", tone: "neutral" },
};

/** /student-home: what the office writes for the students' start page (/home). */
export function StudentHomeAdminView() {
  const [tab, setTab] = useState<"notices" | "office">("notices");
  return (
    <PageContainer>
      <PageHeader
        title="Student Home Page"
        description="Notices, opening hours and place that students and parents see on their home page."
        actions={
          <ButtonLink href="/home" target="_blank" variant="outline" leftIcon={ExternalLink}>
            Open the student page
          </ButtonLink>
        }
      />
      <div className="mb-4">
        <SegmentedTabs
          items={[
            { id: "notices" as const, label: "Notices" },
            { id: "office" as const, label: "Hours and place" },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>
      {tab === "notices" ? <NoticesPanel /> : <OfficePanel />}
    </PageContainer>
  );
}

function NoticesPanel() {
  const { can } = useAuth();
  const toast = useToast();
  const [state, setState] = useState<NoticeState | "">("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Notice | "new" | null>(null);
  const [deleting, setDeleting] = useState<Notice | null>(null);
  const query = { state, page };
  const { data, loading, error, refetch } = useRequest((signal) => studentHomeApi.notices(query, signal), query);
  const rows = data?.data;

  return (
    <>
      <Card flush>
        <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="-m-1 overflow-x-auto p-1">
            <SegmentedTabs
              items={[{ id: "" as NoticeState | "", label: "All" }, ...(Object.keys(STATES) as NoticeState[]).map((id) => ({ id, label: STATES[id].label }))]}
              value={state}
              onChange={(next) => {
                setState(next);
                setPage(1);
              }}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {can("student-home.export") && <ExportButton disabled={!data?.meta.total} onExport={() => studentHomeApi.exportNotices(state)} />}
            {can("student-home.create") && <Button size="sm" leftIcon={Plus} onClick={() => setEditing("new")}>New notice</Button>}
          </div>
        </div>

        {loading && !rows && <div className="space-y-3 p-4">{[0, 1].map((i) => <Skeleton key={i} className="h-20" />)}</div>}
        {!!error && !rows && <ErrorState compact error={error} onRetry={refetch} className="p-6" />}
        {rows?.length === 0 && <EmptyState compact icon={Bell} title={state ? "No notices here" : "No notices yet"} description={state ? undefined : "Students see this part only when there is a notice."} className="py-10" />}
        {rows && rows.length > 0 && (
          <ul className={cn("divide-y divide-border transition-opacity", loading && "opacity-60")}>
            {rows.map((n) => (
              <li key={n.id} className="flex items-start gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <p className="font-semibold break-words" lang="km">{n.title_km}</p>
                    <Badge tone={STATES[n.state].tone} dot>{STATES[n.state].label}</Badge>
                  </div>
                  {n.title_en && <p className="text-sm text-fg-muted">{n.title_en}</p>}
                  <p className="mt-1.5 text-sm leading-relaxed break-words whitespace-pre-line" lang="km">{n.body_km}</p>
                  <p className="mt-1.5 text-xs text-fg-muted">
                    {formatDate(n.starts_on)} to {formatDate(n.ends_on)}
                    {n.created_by && ` · Written by ${n.created_by}`}
                  </p>
                </div>
                <RowActions
                  subject={n.title_en ?? n.title_km}
                  actions={[
                    { id: "edit", label: "Edit", icon: Pencil, hidden: !can("student-home.update"), onSelect: () => setEditing(n) },
                    { id: "delete", label: "Delete", icon: Trash, danger: true, hidden: !can("student-home.delete"), onSelect: () => setDeleting(n) },
                  ]}
                />
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-border px-4 py-3">
          <Pagination page={page} pageCount={data?.meta.last_page ?? 1} total={data?.meta.total} pageSize={20} onPageChange={setPage} disabled={loading} />
        </div>
      </Card>
      <p className="mt-3 text-sm text-fg-muted">Students see the 3 newest notices that are showing now.</p>

      {editing && (
        <NoticeModal
          value={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refetch();
          }}
        />
      )}
      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await studentHomeApi.removeNotice(deleting.id);
          toast.success("Notice deleted");
          refetch();
        }}
        title="Delete this notice?"
        description={deleting ? `“${deleting.title_en ?? deleting.title_km}” disappears from the student page at once.` : undefined}
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        tone="danger"
      />
    </>
  );
}
