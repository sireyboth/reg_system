"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarDays, ClipboardCheck, ClipboardList, Plus, QrCode, RotateCcw, Trash2, TriangleExclamationPoint, Upload, Users, type IconComponent } from "@/components/icons";
import { Badge, Button, Card, ConfirmationDialog, DataTable, EmptyState, ErrorState, Pagination, SearchInput, Select, Skeleton, useToast, type DataTableColumn } from "@/components/ui";
import { SegmentedTabs, ToneIcon, subjectTone, toneStyle, type Tone } from "@/features/exams/ui";
import { formatDate, toOptions, useLookups } from "@/features/students/shared";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { attendanceApi, type AttendanceClass, type AttendanceSummary } from "./api";
import { ClassActions } from "./class-actions";
import { ClassFormModal } from "./class-form";
import { canDeleteClass } from "./delete-class-dialog";
import { ImportSheetsModal } from "./import-sheets-modal";
import { RestoreClassDialog } from "./restore-class-dialog";
import { AttendanceShell } from "./shell";
import { classLine, classPath, timeRange, weekdayText } from "./ui";

const PAGE_SIZE = 20;
const ALL = "all";
type Tab = "today" | "all" | "deleted";

const longDate = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" });

export function AttendanceClassesView() {
  const router = useRouter();
  const toast = useToast();
  const { can, user } = useAuth();
  const canAdd = can("attendance.create");
  const lookups = useLookups();
  // The office's lists are closed to lecturers: their campuses are those of their own classes.
  const own = useRequest((signal) => attendanceApi.classes({ per_page: 100 }, signal), "attendance-my-campuses", { enabled: !!user?.is_lecturer });
  const myCampuses = [...new Map((own.data?.data ?? []).flatMap((c) => (c.campus ? [[c.campus.id, { value: String(c.campus.id), label: c.campus.label }] as const] : []))).values()];
  const summary = useRequest((signal) => attendanceApi.summary(signal), "attendance-summary");
  const [picked, setPicked] = useState<Tab | null>(null);
  const [search, setSearch] = useState("");
  const [campus, setCampus] = useState("");
  const [batch, setBatch] = useState("");
  const [shift, setShift] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [toggling, setToggling] = useState<AttendanceClass | null>(null);
  const [restoring, setRestoring] = useState<AttendanceClass | null>(null);

  // Start on today's classes; on a day without classes (or if the totals fail) start on the full list.
  const tab: Tab = picked ?? (summary.data?.today ? "today" : "all");
  const ready = picked !== null || !!summary.data || !!summary.error;

  const query = { today: tab === "today" ? (1 as const) : undefined, search, campus_id: campus, batch_id: batch, shift_id: shift, page, per_page: PAGE_SIZE };
  const { data, loading, error, refetch } = useRequest((signal) => (tab === "deleted" ? attendanceApi.deletedClasses : attendanceApi.classes)(query, signal), { tab, ...query }, { enabled: ready });
  const filtered = !!(search || campus || batch || shift);

  const filter = (setter: (v: string) => void) => (v: string) => {
    setter(v === ALL ? "" : v);
    setPage(1);
  };
  const showTab = (next: Tab) => {
    setPicked(next);
    setPage(1);
  };


  const columns: DataTableColumn<AttendanceClass>[] = [
    {
      key: "subject",
      header: "Class",
      className: "min-w-44 whitespace-normal",
      cell: (c) => (
        <div style={toneStyle(subjectTone(c.subject))}>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-(--tone)" />
            {/* The link keeps the row reachable by keyboard; stopPropagation avoids opening the class twice. */}
            {c.deleted_at ? (
              <span className="font-semibold break-words">{c.subject}</span>
            ) : (
              <Link href={`/attendance/classes/${c.id}`} onClick={(e) => e.stopPropagation()} className="font-semibold break-words hover:underline">
                {c.subject}
              </Link>
            )}
            {c.disabled && <Badge tone="warning">Disabled</Badge>}
            {c.today_session && (
              <Badge tone={c.today_session.is_open ? "success" : "neutral"} dot>
                {c.today_session.is_open ? "Open now" : "Closed"}
              </Badge>
            )}
          </p>
          <p className="text-xs text-fg-muted">{classLine(c)}</p>
          {/* Phones hide the Time column, so the time moves under the name. */}
          <p className="text-xs text-fg-muted md:hidden">
            {timeRange(c.start_time, c.end_time)} · {weekdayText(c.weekdays)}
          </p>
          {c.deleted_at && <p className="text-xs text-fg-muted md:hidden">Deleted {deletedText(c)}</p>}
        </div>
      ),
    },
    {
      key: "time",
      header: "Time",
      hideBelow: "md",
      cell: (c) => (
        <div>
          <p className="font-medium">{timeRange(c.start_time, c.end_time)}</p>
          <p className="text-xs text-fg-muted">{weekdayText(c.weekdays)}</p>
        </div>
      ),
    },
    { key: "place", header: "Campus · Room", hideBelow: "lg", cell: (c) => [c.campus?.label, c.room && `Room ${c.room}`].filter(Boolean).join(" · ") || "—" },
    // A lecturer only sees their own classes, so their name on every row says nothing.
    ...(user?.is_lecturer ? [] : [{ key: "lecturer", header: "Lecturer", hideBelow: "lg", cell: (c) => c.lecturer?.name ?? <span className="text-fg-muted">No lecturer</span> } satisfies DataTableColumn<AttendanceClass>]),
    { key: "students_count", header: "Students", align: "center", hideBelow: "sm" },
    { key: "sessions_count", header: "Meetings", align: "center", hideBelow: "sm" },
    ...(tab === "deleted"
      ? [
          {
            key: "deleted_at",
            header: "Deleted",
            hideBelow: "md",
            cell: (c) => (
              <div>
                <p>{formatDate(c.deleted_at, true)}</p>
                {c.deleted_by && <p className="text-xs text-fg-muted">by {c.deleted_by}</p>}
              </div>
            ),
          } satisfies DataTableColumn<AttendanceClass>,
        ]
      : []),
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      cell: (c) =>
        c.deleted_at ? (
          <Button size="sm" variant="outline" leftIcon={RotateCcw} onClick={() => setRestoring(c)}>
            Restore
          </Button>
        ) : (
          <ClassActions
            item={c}
            canOpen={can("attendance.update")}
            showOpen={tab === "today"}
            onToggle={canAdd ? () => setToggling(c) : undefined}
          />
        ),
    },
  ];

  const count = (n: number | undefined) => n !== undefined && <span className="ml-1.5 text-xs font-normal tabular-nums text-fg-muted">{n}</span>;

  return (
    <AttendanceShell
      description={user?.is_lecturer ? "Choose a class, then show the QR code or mark by hand." : "Open a class session, show the QR code, and students scan it with their own phone."}
      actions={
        canAdd && (
          <>
            <Button variant="outline" leftIcon={Upload} onClick={() => setImporting(true)}>
              Import attendance
            </Button>
            <Button leftIcon={Plus} onClick={() => setCreating(true)}>
              New class
            </Button>
          </>
        )
      }
    >
      {summary.error && !summary.data ? (
        <ErrorState compact className="mb-5" title="Could not load the totals" error={summary.error} onRetry={summary.refetch} />
      ) : (
        <Totals data={summary.data} />
      )}

      <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-center">
        <div className="shrink-0">
          <SegmentedTabs<Tab>
            value={tab}
            onChange={showTab}
            items={[
              { id: "today", label: <span className="whitespace-nowrap">Today{count(summary.data?.today)}</span> },
              { id: "all", label: <span className="whitespace-nowrap">All classes{count(summary.data?.classes)}</span> },
              ...(canDeleteClass(can) ? [{ id: "deleted" as const, label: "Deleted" }] : []),
            ]}
          />
        </div>
        <SearchInput
          className="xl:ml-auto xl:w-72"
          placeholder="Search subject or room…"
          loading={loading && !!search}
          onSearch={(v) => {
            setSearch(v);
            setPage(1);
          }}
        />
        {/* Lecturers pick the campus; the office also narrows by batch and shift. */}
        <div className={cn("gap-2 xl:flex", can("attendance.create") ? "grid grid-cols-3" : "flex flex-col")}>
          <Select aria-label="Campus" className="xl:w-40" value={campus || ALL} onValueChange={filter(setCampus)} options={[{ value: ALL, label: "Any campus" }, ...(user?.is_lecturer ? myCampuses : toOptions(lookups.data?.campuses))]} />
          {can("attendance.create") && (
            <>
              <Select
                aria-label="Batch"
                className="xl:w-36"
                value={batch || ALL}
                onValueChange={filter(setBatch)}
                options={[{ value: ALL, label: "Any batch" }, ...(lookups.data?.batches ?? []).map((b) => ({ value: String(b.id), label: b.code || b.name_en }))]}
              />
              <Select aria-label="Shift" className="xl:w-36" value={shift || ALL} onValueChange={filter(setShift)} options={[{ value: ALL, label: "Any shift" }, ...toOptions(lookups.data?.shifts)]} />
            </>
          )}
        </div>
      </div>

      <Card flush>
        <DataTable
          caption="Classes"
          columns={columns}
          rows={data?.data}
          // Until the totals arrive the tab is unknown: show the skeleton, not "no classes".
          loading={loading || !ready}
          error={error}
          onRetry={refetch}
          getRowId={(c) => c.id}
          rowNumberOffset={(page - 1) * PAGE_SIZE}
          // A deleted class has no page until it is restored.
          onRowClick={tab === "deleted" ? undefined : (c) => router.push(`/attendance/classes/${c.id}`)}
          empty={
          <EmptyState
            compact
            icon={tab === "deleted" ? Trash2 : ClipboardCheck}
            title={filtered ? "No matching classes" : tab === "deleted" ? "No deleted classes" : tab === "today" ? "No classes today" : "No classes yet"}
            description={
              filtered
                ? "Try another search or filter."
                : tab === "deleted"
                  ? "A class you delete is kept here with its attendance and scores, and can be restored."
                : tab === "today"
                  ? "No class has a lesson on this day of the week."
                  : can("attendance.create")
                    ? "Create a class: its list is filled from the main student list."
                    : "The Registrar's Office sets up your classes. Contact them if one is missing."
            }
            action={
              tab === "today" ? (
                <Button variant="outline" onClick={() => showTab("all")}>
                  See all classes
                </Button>
              ) : undefined
            }
          />
          }
        />
      </Card>
      {data && data.meta.last_page > 1 && (
        <div className="mt-4">
          <Pagination page={page} pageCount={data.meta.last_page} total={data.meta.total} pageSize={PAGE_SIZE} onPageChange={setPage} disabled={loading} />
        </div>
      )}

      <ConfirmationDialog
        open={!!toggling}
        onClose={() => setToggling(null)}
        title={toggling?.disabled ? "Enable this class?" : "Disable this class?"}
        description={
          toggling &&
          (toggling.disabled
            ? `${toggling.subject} (${classLine(toggling)}) takes attendance again and returns to the lecturer's list.`
            : `${toggling.subject} (${classLine(toggling)}) stops taking attendance and leaves the lecturer's list. Nothing is deleted.`)
        }
        confirmLabel={toggling?.disabled ? "Enable" : "Disable"}
        onConfirm={async () => {
          if (!toggling) return;
          await attendanceApi.setClassDisabled(toggling.id, !toggling.disabled);
          toast.success(toggling.disabled ? "Class enabled" : "Class disabled");
          summary.refetch();
          refetch();
        }}
      />

      {restoring && (
        <RestoreClassDialog
          item={restoring}
          onClose={() => setRestoring(null)}
          onRestored={() => {
            summary.refetch();
            refetch();
          }}
        />
      )}

      {importing && (
        <ImportSheetsModal
          onClose={() => setImporting(false)}
          onImported={() => {
            summary.refetch();
            refetch();
          }}
        />
      )}

      {creating && (
        <ClassFormModal
          value={null}
          onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setCreating(false);
            router.push(classPath(saved));
          }}
        />
      )}
    </AttendanceShell>
  );
}

/** "1 Jan 2027, 10:30 by Dara". */
const deletedText = (c: AttendanceClass) => [formatDate(c.deleted_at, true), c.deleted_by && `by ${c.deleted_by}`].filter(Boolean).join(" ");

function Totals({ data }: { data: AttendanceSummary | undefined }) {
  if (!data) {
    return (
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className={cn("h-[104px] rounded-[18px]", i > 1 && "max-sm:hidden")} />
        ))}
      </div>
    );
  }
  const open = data.open_today + data.open_earlier;
  return (
    <section aria-label="Attendance totals" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Total icon={CalendarDays} tone="indigo" label="Classes today" value={data.today} hint={longDate.format(new Date(`${data.date}T00:00:00`))} />
      {/* A forgotten session is a problem: students who did not scan get no U until it is closed. */}
      <Total
        icon={data.open_earlier ? TriangleExclamationPoint : QrCode}
        tone={data.open_earlier ? "orange" : "green"}
        label="Open sessions"
        value={open}
        hint={data.open_earlier ? `${data.open_earlier} not closed from earlier days` : open ? "Students can scan now" : "None open right now"}
      />
      <Total icon={ClipboardList} tone="blue" label="All classes" value={data.classes} hint="Set up in the system" className="max-sm:hidden" />
      <Total icon={Users} tone="purple" label="Students" value={data.students} hint="On at least one class list" className="max-sm:hidden" />
    </section>
  );
}

function Total({ icon, tone, label, value, hint, className }: { icon: IconComponent; tone: Tone; label: string; value: number; hint: string; className?: string }) {
  return (
    <div className={cn("idc-glass flex items-start justify-between gap-2 p-4", className)}>
      <div className="min-w-0">
        <p className="text-[13px] text-fg-muted">{label}</p>
        <p className="mt-1.5 text-2xl font-bold leading-none tabular-nums">{value.toLocaleString()}</p>
        <p className="mt-2 text-xs text-fg-muted">{hint}</p>
      </div>
      <ToneIcon icon={icon} tone={tone} className="hidden sm:inline-grid" />
    </div>
  );
}
