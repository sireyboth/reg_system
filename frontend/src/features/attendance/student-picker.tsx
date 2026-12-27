"use client";

import { useState } from "react";
import { Search, UserPlus } from "@/components/icons";
import { Badge, Button, Checkbox, EmptyState, ErrorState, Modal, Pagination, SearchInput, Select, Skeleton, useToast } from "@/components/ui";
import { toOptions, useLookups } from "@/features/students/shared";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { SegmentedTabs } from "@/features/exams/ui";
import { attendanceApi, type AttendanceClass, type Candidate, type ClassDetail } from "./api";
import { StudentImport } from "./student-import";
import { UnlistedStudentForm } from "./unlisted-student-form";

const ALL = "all";
const PAGE_SIZE = 50;
/** The backend takes this many at once. */
const MAX_PICKED = 500;

/**
 * Add students to a class: pick them in the main list (search, filter, tick; ticks stay when the filter or page
 * changes) or upload an Excel list. `onAdded` gets the new class page, or nothing after an upload.
 */
export function StudentPicker({ item, onClose, onAdded }: { item: AttendanceClass; onClose: () => void; onAdded: (d?: ClassDetail) => void }) {
  const toast = useToast();
  const lookups = useLookups();
  const [way, setWay] = useState<"list" | "file" | "new">("list");
  const [uploading, setUploading] = useState(false);
  const [search, setSearch] = useState("");
  // A class with chosen students starts on its own batch and shift. An automatic one already has those.
  const [filters, setFilters] = useState(() => ({
    campus_id: item.campus ? String(item.campus.id) : "",
    batch_id: !item.auto_fill && item.batch ? String(item.batch.id) : "",
    shift_id: !item.auto_fill && item.shift ? String(item.shift.id) : "",
    major_id: !item.auto_fill && item.major_ids.length === 1 ? String(item.major_ids[0]) : "",
  }));
  const [activeOnly, setActiveOnly] = useState(true);
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<Set<number>>(new Set());

  const query = { ...filters, search, active: activeOnly ? (1 as const) : undefined, page, per_page: PAGE_SIZE };
  const { data, loading, error, refetch } = useRequest((signal) => attendanceApi.candidates(item.id, query, signal), ["attendance-candidates", item.id, query]);

  const add = useAsyncAction(() => attendanceApi.addStudents(item.id, [...picked]), {
    onSuccess: (r) => {
      const left = picked.size - r.added;
      toast.success(`${r.added} student${r.added === 1 ? "" : "s"} added`, { description: left ? `${left} left out: the same ID is already on the list.` : item.subject });
      onAdded(r.data);
    },
    onError: (e) => toast.error("Could not add the students", { description: getErrorMessage(e) }),
  });

  const filter = (key: keyof typeof filters) => (v: string) => {
    setFilters((f) => ({ ...f, [key]: v === ALL ? "" : v }));
    setPage(1);
  };
  const tick = (ids: number[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  const L = lookups.data;
  const free = (data?.data ?? []).filter((s) => !s.listed).map((s) => s.id);
  const ticked = free.filter((id) => picked.has(id)).length;

  return (
    <Modal
      open
      size="xl"
      title="Add students"
      description={[item.subject, item.lecturer?.name].filter(Boolean).join(" · ")}
      onClose={onClose}
      dismissible={!add.pending && !uploading}
      footer={
        <>
          {way === "list" && picked.size > 0 && (
            <Button variant="ghost" className="mr-auto" onClick={() => setPicked(new Set())} disabled={add.pending}>
              Clear
            </Button>
          )}
          <Button variant="outline" onClick={onClose} disabled={add.pending || uploading}>
            Cancel
          </Button>
          {way === "list" && <Button leftIcon={UserPlus} loading={add.pending} disabled={!picked.size || picked.size > MAX_PICKED} onClick={() => void add.run()}>
            {picked.size > MAX_PICKED ? `At most ${MAX_PICKED} at once` : picked.size ? `Add ${picked.size} student${picked.size === 1 ? "" : "s"}` : "Add students"}
          </Button>}
        </>
      }
    >
      <div className="mb-4">
        <SegmentedTabs
          value={way}
          onChange={(v) => !uploading && setWay(v)}
          items={[
            { id: "list", label: "Student list" },
            { id: "file", label: "Import Excel" },
            { id: "new", label: "Not in list" },
          ]}
        />
      </div>
      {way === "new" ? (
        <UnlistedStudentForm item={item} onAdded={onAdded} />
      ) : way === "file" ? (
        <StudentImport
          classId={item.id}
          onPending={setUploading}
          onImported={(r) => {
            toast.success(`${r.added} student${r.added === 1 ? "" : "s"} added`, { description: item.subject });
            onAdded();
          }}
        />
      ) : (
      <div className="space-y-3">
        <SearchInput
          label="Search the student list"
          placeholder="Name, student ID or phone…"
          loading={loading && !!search}
          onSearch={(v) => {
            setSearch(v);
            setPage(1);
          }}
        />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Select aria-label="Campus" value={filters.campus_id || ALL} onValueChange={filter("campus_id")} options={[{ value: ALL, label: "Any campus" }, ...toOptions(L?.campuses)]} />
          <Select
            aria-label="Batch"
            value={filters.batch_id || ALL}
            onValueChange={filter("batch_id")}
            options={[{ value: ALL, label: "Any batch" }, ...(L?.batches ?? []).map((b) => ({ value: String(b.id), label: b.code || b.name_en }))]}
          />
          <Select aria-label="Shift" value={filters.shift_id || ALL} onValueChange={filter("shift_id")} options={[{ value: ALL, label: "Any shift" }, ...toOptions(L?.shifts)]} />
          <Select aria-label="Major" value={filters.major_id || ALL} onValueChange={filter("major_id")} options={[{ value: ALL, label: "Any major" }, ...toOptions(L?.majors)]} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
          <Checkbox
            label="Active students only"
            checked={activeOnly}
            onCheckedChange={(on) => {
              setActiveOnly(on);
              setPage(1);
            }}
          />
          {data && <span className="tabular-nums text-fg-muted">{data.meta.total.toLocaleString()} found</span>}
        </div>

        {error ? (
          <ErrorState compact title="Could not load the students" error={error} onRetry={refetch} />
        ) : !data ? (
          <div role="status" aria-label="Loading students" className="space-y-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-14 rounded-lg" />
            ))}
          </div>
        ) : data.data.length === 0 ? (
          <EmptyState compact icon={Search} title="No students found" description="Try another name or ID, or choose “Any” in the filters." />
        ) : (
          <>
            <div className="overflow-hidden rounded-xl border border-border">
              <div className="border-b border-border bg-surface-muted px-3 py-2.5 text-sm">
                <Checkbox label="Select everyone on this page" disabled={!free.length} checked={free.length > 0 && ticked === free.length} indeterminate={ticked > 0 && ticked < free.length} onCheckedChange={(on) => tick(free, on)} />
              </div>
              <ul aria-busy={loading} className={cn("divide-y divide-border transition-opacity", loading && "opacity-60")}>
                {data.data.map((s) => (
                  <Row key={s.id} student={s} on={picked.has(s.id)} onChange={(on) => tick([s.id], on)} />
                ))}
              </ul>
            </div>
            <Pagination page={page} pageCount={data.meta.last_page} total={data.meta.total} pageSize={PAGE_SIZE} onPageChange={setPage} disabled={loading} />
          </>
        )}
      </div>
      )}
    </Modal>
  );
}

function Row({ student: s, on, onChange }: { student: Candidate; on: boolean; onChange: (on: boolean) => void }) {
  const facts = [s.major, s.batch, s.shift, s.year_level && `Year ${s.year_level} / Sem ${s.semester ?? "—"}`].filter(Boolean).join(" · ");
  return (
    // The whole line is the tick box: easy to hit with a thumb.
    <li>
      <label className={cn("flex items-center gap-3 px-3 py-2.5", s.listed ? "opacity-60" : "cursor-pointer hover:bg-surface-muted", on && "bg-primary-soft")}>
        <input type="checkbox" className="size-4 shrink-0 accent-(--primary)" checked={on || s.listed} disabled={s.listed} onChange={(e) => onChange(e.target.checked)} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-semibold">{s.name_en || s.name_kh}</span>
            {s.name_en && s.name_kh && <span className="text-fg-muted">{s.name_kh}</span>}
          </span>
          <span className="mt-0.5 block text-xs text-fg-muted">
            <span className="font-medium tabular-nums text-fg">{s.student_code}</span>
            {facts && ` · ${facts}`}
          </span>
        </span>
        {s.listed && <Badge tone="neutral">In this class</Badge>}
      </label>
    </li>
  );
}
