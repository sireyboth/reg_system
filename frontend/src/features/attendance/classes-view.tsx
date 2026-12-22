"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ClipboardCheck, Clock, Plus, Settings } from "@/components/icons";
import {
  Button,
  ButtonLink,
  Card,
  DataTable,
  EmptyState,
  PageContainer,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  type DataTableColumn,
} from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { useAuth } from "@/providers/auth-provider";
import { toOptions, useLookups } from "@/features/students/shared";
import { attendanceApi, type AttendanceClass } from "./api";
import { ClassFormModal } from "./class-form";
import { classLine, weekdayText } from "./ui";

const PAGE_SIZE = 20;
const ALL = "all";

export function AttendanceClassesView() {
  const router = useRouter();
  const { can } = useAuth();
  const lookups = useLookups();
  const [search, setSearch] = useState("");
  const [campus, setCampus] = useState("");
  const [batch, setBatch] = useState("");
  const [shift, setShift] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);

  const query = { search, campus_id: campus, batch_id: batch, shift_id: shift, page, per_page: PAGE_SIZE };
  const { data, loading, error, refetch } = useRequest((signal) => attendanceApi.classes(query, signal), query);
  const filtered = !!(search || campus || batch || shift);

  const filter = (setter: (v: string) => void) => (v: string) => {
    setter(v === ALL ? "" : v);
    setPage(1);
  };

  const columns: DataTableColumn<AttendanceClass>[] = [
    {
      key: "subject",
      header: "Subject",
      cell: (c) => (
        <div className="min-w-0">
          <p className="font-medium">{c.subject}</p>
          <p className="text-xs text-fg-muted">{c.lecturer ? c.lecturer.name : "No lecturer"}</p>
        </div>
      ),
    },
    { key: "class", header: "Class", cell: (c) => <span className="text-sm">{classLine(c)}</span>, hideBelow: "md" },
    {
      key: "when",
      header: "When",
      cell: (c) => (
        <div className="text-sm">
          <p>{weekdayText(c.weekdays)}</p>
          <p className="inline-flex items-center gap-1 text-xs text-fg-muted">
            <Clock className="size-3" />
            {c.start_time}–{c.end_time}
          </p>
        </div>
      ),
    },
    { key: "room", header: "Room", cell: (c) => c.room || "—", hideBelow: "sm" },
    { key: "students", header: "Students", align: "right", cell: (c) => <span className="tabular-nums">{c.students_count ?? 0}</span> },
    { key: "meetings", header: "Meetings", align: "right", cell: (c) => <span className="tabular-nums">{c.sessions_count ?? 0}</span>, hideBelow: "sm" },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Class Attendance"
        description="Class lists come from the main student list. The lecturer shows a QR code that changes every 30 seconds; students scan it on campus with their own phone."
        actions={
          can("attendance.create") && (
            <>
              <ButtonLink href="/attendance/settings" variant="outline" leftIcon={Settings}>
                Settings
              </ButtonLink>
              <Button leftIcon={Plus} onClick={() => setCreating(true)}>
                New class
              </Button>
            </>
          )
        }
      />

      <Card flush>
        <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center">
          <SearchInput
            className="lg:max-w-xs"
            placeholder="Search subject or room…"
            loading={loading && !!search}
            onSearch={(v) => {
              setSearch(v);
              setPage(1);
            }}
          />
          <div className="grid grid-cols-3 gap-3 lg:ml-auto lg:flex">
            <Select aria-label="Campus" className="lg:w-40" value={campus || ALL} onValueChange={filter(setCampus)} options={[{ value: ALL, label: "Any campus" }, ...toOptions(lookups.data?.campuses)]} />
            <Select
              aria-label="Batch"
              className="lg:w-36"
              value={batch || ALL}
              onValueChange={filter(setBatch)}
              options={[{ value: ALL, label: "Any batch" }, ...(lookups.data?.batches ?? []).map((b) => ({ value: String(b.id), label: b.code || b.name_en }))]}
            />
            <Select aria-label="Shift" className="lg:w-36" value={shift || ALL} onValueChange={filter(setShift)} options={[{ value: ALL, label: "Any shift" }, ...toOptions(lookups.data?.shifts)]} />
          </div>
        </div>
        <DataTable
          caption="Attendance classes"
          rowNumberOffset={data ? (data.meta.current_page - 1) * data.meta.per_page : 0}
          columns={columns}
          rows={data?.data}
          getRowId={(c) => c.id}
          loading={loading}
          error={error}
          onRetry={refetch}
          onRowClick={(c) => router.push(`/attendance/classes/${c.id}`)}
          empty={
            <EmptyState
              compact
              icon={ClipboardCheck}
              title={filtered ? "No matching classes" : "No classes yet"}
              description={
                filtered
                  ? "Try another search or filter."
                  : can("attendance.create")
                    ? "Create a class: its list is filled from the main student list."
                    : "Classes you teach appear here once the registrar sets them up."
              }
            />
          }
        />
        <div className="border-t border-border px-4 py-3">
          <Pagination page={page} pageCount={data?.meta.last_page ?? 1} total={data?.meta.total} pageSize={PAGE_SIZE} onPageChange={setPage} disabled={loading} />
        </div>
      </Card>

      {creating && (
        <ClassFormModal
          value={null}
          onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setCreating(false);
            router.push(`/attendance/classes/${saved.id}`);
          }}
        />
      )}
    </PageContainer>
  );
}
