"use client";

import { facultyColor } from "@/features/monthly-report/chart-colors";
import { Female } from "@/components/female";
import { ShiftViewTabs, type ShiftView } from "@/components/shift-view";
import { Fragment, useMemo, useState, type CSSProperties } from "react";
import { Building, Check, Pencil, RefreshCw } from "@/components/icons";
import { Button, Card, EmptyState, ErrorState, IconButton, PageContainer, PageHeader, Skeleton, useToast, FilterPanel } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api";
import { cellTone, headTone, SHIFT_COLORS as SHIFT_HEAD, sheetGrid as grid } from "@/components/report-table";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { ChoiceSelect } from "@/features/students/shared";
import { SegmentedTabs } from "@/features/exams/ui";
import { classReportApi, slotKey, type ClassReport, type ClassReportFilters, type ClassRoomSlot } from "./api";

const nf = new Intl.NumberFormat("en-US");

/** Colours that mark which rows share a class (the sheet's merged blocks). */
const CLASS_TINTS = ["#2563eb", "#d97706", "#16a34a", "#c026d3", "#ea580c", "#0891b2", "#7c3aed", "#a16207"];

type Row = { majorId: number; groupId: number | null; facultyId: number | null };
type Cell = { active: number; unpaid: number; female_active: number; female_unpaid: number };
/** One class in one shift: its rows (indexes into the block's rows), room and total. */
type ClassInfo = { room: string | null; rows: number[]; total: number; female: number; tint: string | null; contiguous: boolean };

/**
 * Students by class (for APDO and the registrar): each major's Active and Unpaid students per shift from
 * the live main list, the room of each class (CL), and the class total (TO). Majors given the same room in
 * a shift are one combined class.
 */
export function StudentsByClassView() {
  const [filters, setFilters] = useState<ClassReportFilters>({});
  const [editing, setEditing] = useState(false);
  const [shiftView, setShiftView] = useState<ShiftView>("all");
  const [names, setNames] = useState<"code" | "name">("code");
  const { data, loading, error, refetch } = useRequest((signal) => classReportApi.get(filters, signal), filters);
  const { can } = useAuth();
  const canEdit = can("monthly-report.update");
  const set = (key: keyof ClassReportFilters) => (value: string) => setFilters((f) => ({ ...f, [key]: value || undefined }));

  return (
    <PageContainer width="full">
      <PageHeader
        title="Students by Class"
        titleInTabs
        description="Students and rooms by major and shift."
        actions={
          canEdit && data && data.blocks.length > 0 ? (
            <Button variant={editing ? "primary" : "outline"} leftIcon={editing ? Check : Pencil} onClick={() => setEditing((e) => !e)}>
              {editing ? "Done" : "Edit rooms"}
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-5">
        <Card>
          <FilterPanel active={Object.values(filters).filter(Boolean).length}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <ChoiceSelect id="sbc-campus" label="Campus" emptyLabel="All campuses" value={filters.campus_id ?? ""} onChange={set("campus_id")} options={(data?.filters.campuses ?? []).map((c) => ({ value: String(c.id), label: c.label }))} />
              <ChoiceSelect id="sbc-batch" label="Batch" emptyLabel="All batches" value={filters.batch_id ?? ""} onChange={set("batch_id")} options={(data?.filters.batches ?? []).map((b) => ({ value: String(b.id), label: b.label }))} />
              <ChoiceSelect
                id="sbc-year"
                label="Year"
                emptyLabel="Year I–V (all)"
                value={filters.year_level ?? ""}
                onChange={set("year_level")}
                options={Array.from({ length: data?.filters.year_levels ?? 5 }, (_, i) => ({ value: String(i + 1), label: `Year ${i + 1}` }))}
              />
              <ChoiceSelect
                id="sbc-semester"
                label="Semester"
                emptyLabel="Any semester"
                value={filters.semester ?? ""}
                onChange={set("semester")}
                options={Array.from({ length: data?.filters.semesters_per_year ?? 2 }, (_, i) => ({ value: String(i + 1), label: `Semester ${i + 1}` }))}
              />
              <div className="flex items-end">
                <IconButton icon={RefreshCw} label="Refresh" variant="outline" onClick={refetch} disabled={loading} />
              </div>
            </div>
          </FilterPanel>
        </Card>

        {data && data.blocks.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <ShiftViewTabs shifts={data.shifts.map((s) => ({ id: String(s.id), label: s.label }))} value={shiftView} onChange={setShiftView} />
            <SegmentedTabs<"code" | "name">
              items={[
                { id: "code", label: "Major code" },
                { id: "name", label: "Major name" },
              ]}
              value={names}
              onChange={setNames}
            />
          </div>
        )}

        {editing && (
          <div className="rounded-xl border border-info/30 bg-info-soft px-4 py-3 text-sm text-info-soft-fg">
            <p className="font-semibold">Type the room number in each CL box. It saves when you press Enter or leave the box. Pick one shift above to type its rooms with no scrolling.</p>
            <p className="mt-0.5">
              To combine majors into one class, give them the same room in the same shift (for example 602 for Accounting and Banking and Finance in the morning).
              Clear a box to remove the room.
            </p>
          </div>
        )}

        {error && !data ? (
          <Card>
            <ErrorState error={error} onRetry={refetch} />
          </Card>
        ) : !data ? (
          <Skeleton className="h-[520px] rounded-xl" />
        ) : data.blocks.length === 0 ? (
          <Card>
            <EmptyState icon={Building} title="No students for these filters" description="Students with a batch, major and shift in the main list appear here." />
          </Card>
        ) : (
          <div className={cn("flex flex-col gap-6 transition-opacity", loading && "opacity-60")}>
            {data.blocks
              .filter((b) => data.cells.some((c) => c.campus_id === b.campus_id && c.batch_id === b.batch_id && c.active > 0))
              .map((b) => (
              <BlockTable key={`${b.campus_id}-${b.batch_id}`} data={data} campusId={b.campus_id} batchId={b.batch_id} editing={editing} shiftView={shiftView} byCode={names === "code"} />
            ))}
            <p className="text-xs text-fg-muted">
              Counted live from the main list on {new Date(data.generated_at).toLocaleString()}. Active and Unpaid follow the Monthly Report: Bachelor and Associate only, Active = current semester
              Active, Re-enrolled, Campus move in, Transferred or Unpaid; Unpaid = semester status Unpaid. TO = students in the class; CL = its room.
            </p>
          </div>
        )}
      </div>
    </PageContainer>
  );
}

/* One campus and batch ------------------------------------------------------------------------- */

function BlockTable({ data, campusId, batchId, editing, shiftView, byCode }: { data: ClassReport; campusId: number | null; batchId: number | null; editing: boolean; shiftView: ShiftView; byCode: boolean }) {
  const toast = useToast();
  // Rooms saved from this page, layered over what the server sent, so a change shows at once.
  const [roomEdits, setRoomEdits] = useState<Map<string, string>>(new Map());

  const { rows, cells } = useMemo(() => {
    const cellMap = new Map<string, Cell>();
    const present = new Set<string>();
    for (const c of data.cells) {
      if (c.campus_id !== campusId || c.batch_id !== batchId || c.major_id === null) continue;
      present.add(`${c.major_id}|${c.class_group_id ?? ""}`);
      if (c.shift_id === null) continue;
      cellMap.set(`${c.major_id}|${c.class_group_id ?? ""}|${c.shift_id}`, { active: c.active, unpaid: c.unpaid, female_active: c.female_active, female_unpaid: c.female_unpaid });
    }
    // Faculties in their order, majors in theirs, then student group.
    const facultyRank = new Map(data.faculties.map((f, i) => [f.id, i]));
    const majorRank = new Map(data.majors.map((m, i) => [m.id, i]));
    const majorOf = new Map(data.majors.map((m) => [m.id, m]));
    const list: Row[] = [...present].map((key) => {
      const [m, g] = key.split("|");
      return { majorId: Number(m), groupId: g ? Number(g) : null, facultyId: majorOf.get(Number(m))?.faculty_id ?? null };
    });
    list.sort(
      (a, b) =>
        (facultyRank.get(a.facultyId ?? -1) ?? 999) - (facultyRank.get(b.facultyId ?? -1) ?? 999) ||
        (majorRank.get(a.majorId) ?? 999) - (majorRank.get(b.majorId) ?? 999) ||
        (data.class_groups[String(a.groupId)] ?? "").localeCompare(data.class_groups[String(b.groupId)] ?? ""),
    );
    return { rows: list, cells: cellMap };
  }, [data, campusId, batchId]);

  const slotOf = (row: Row, shiftId: number): ClassRoomSlot => ({ campus_id: campusId, batch_id: batchId, shift_id: shiftId, major_id: row.majorId, class_group_id: row.groupId });
  const serverRooms = useMemo(() => new Map(data.rooms.map((r) => [slotKey(r), r.room])), [data.rooms]);
  const roomOf = (row: Row, shiftId: number) => {
    const key = slotKey(slotOf(row, shiftId));
    return (roomEdits.has(key) ? roomEdits.get(key) : serverRooms.get(key)) || null;
  };
  const cellOf = (row: Row, shiftId: number): Cell => cells.get(`${row.majorId}|${row.groupId ?? ""}|${shiftId}`) ?? { active: 0, unpaid: 0, female_active: 0, female_unpaid: 0 };

  // Classes per shift: rows with the same room form one class; a row without a room is its own class.
  const classes = new Map<number, ClassInfo[]>();
  const classOfRow = new Map<string, ClassInfo>();
  for (const s of data.shifts) {
    const byRoom = new Map<string, ClassInfo>();
    const list: ClassInfo[] = [];
    rows.forEach((row, i) => {
      const room = roomOf(row, s.id);
      const { active, female_active } = cellOf(row, s.id);
      if (room) {
        const k = room.toLowerCase();
        let info = byRoom.get(k);
        if (!info) {
          info = { room, rows: [], total: 0, female: 0, tint: null, contiguous: true };
          byRoom.set(k, info);
          list.push(info);
        }
        info.rows.push(i);
        info.total += active;
        info.female += female_active;
      } else {
        list.push({ room: null, rows: [i], total: active, female: female_active, tint: null, contiguous: true });
      }
    });
    let tintIndex = 0;
    for (const info of list) {
      info.contiguous = info.rows.every((r, j) => j === 0 || r === info.rows[j - 1] + 1);
      if (info.room) info.tint = CLASS_TINTS[tintIndex++ % CLASS_TINTS.length];
      for (const r of info.rows) classOfRow.set(`${r}|${s.id}`, info);
    }
    classes.set(s.id, list);
  }

  const saveRoom = async (row: Row, shiftId: number, value: string) => {
    const slot = slotOf(row, shiftId);
    const key = slotKey(slot);
    const before = roomOf(row, shiftId) ?? "";
    const next = value.trim();
    if (next === before) return;
    setRoomEdits((m) => new Map(m).set(key, next));
    try {
      await classReportApi.saveRoom(slot, next);
    } catch (err) {
      setRoomEdits((m) => new Map(m).set(key, before));
      toast.error("Could not save the room", { description: getErrorMessage(err) });
    }
  };

  // Faculty column: one merged cell per run of rows in the same faculty.
  const facultySpan = rows.map((row, i) => {
    if (i > 0 && rows[i - 1].facultyId === row.facultyId) return 0;
    let n = 1;
    while (rows[i + n]?.facultyId === row.facultyId) n++;
    return n;
  });

  const facultyOf = new Map(data.faculties.map((f) => [f.id, f]));
  const majorOf = new Map(data.majors.map((m) => [m.id, m]));
  const campusLabel = campusId === null ? "No campus" : (data.campuses[String(campusId)] ?? "—");
  const batchLabel = batchId === null ? "No batch" : (data.batches[String(batchId)] ?? "—");

  const totals = data.shifts.map((s) => {
    const list = classes.get(s.id) ?? [];
    const active = rows.reduce((sum, r) => sum + cellOf(r, s.id).active, 0);
    const unpaid = rows.reduce((sum, r) => sum + cellOf(r, s.id).unpaid, 0);
    const female = rows.reduce((sum, r) => sum + cellOf(r, s.id).female_active, 0);
    const femaleUnpaid = rows.reduce((sum, r) => sum + cellOf(r, s.id).female_unpaid, 0);
    return { active, unpaid, female, femaleUnpaid, rooms: list.filter((c) => c.room).length };
  });
  const grandActive = totals.reduce((sum, t) => sum + t.active, 0);
  const grandFemale = totals.reduce((sum, t) => sum + t.female, 0);

  // "Total only" keeps each shift's class total and room, and adds one total for all shifts.
  const totalsOnly = shiftView === "total";
  const visible = data.shifts.map((s, index) => ({ s, index })).filter(({ s }) => shiftView === "all" || totalsOnly || String(s.id) === shiftView);
  const heads = totalsOnly ? ["TO", "CL"] : ["Active", "Unpaid", "TO", "CL"];
  const hasGroups = rows.some((r) => r.groupId !== null);

  const td = cn(grid.td, "max-sm:px-1");
  const zero = (n: number) => (n === 0 ? grid.zero : "font-semibold");

  return (
    <section aria-label={`${campusLabel}, ${batchLabel}`} className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
        <p className="text-base font-bold">
          {campusLabel} · {batchLabel}
        </p>
        <p className="text-sm text-fg-muted">{nf.format(grandActive)} active students · ♀ {nf.format(grandFemale)}</p>
      </header>
      <div className="overflow-x-auto">
        {/* Only as wide as its columns need, and not stretched apart when few are shown. */}
        <table className={cn(grid.table, "min-w-full")}>
          <thead>
            <tr>
              <th rowSpan={2} className={cn(grid.th, "px-3 uppercase max-sm:px-1")}>
                Faculty
              </th>
              <th rowSpan={2} className={cn(grid.th, "sticky left-0 z-10 px-3 text-left uppercase max-sm:px-1")}>
                Major
              </th>
              {hasGroups && (
                <th rowSpan={2} className={cn(grid.th, "uppercase")}>
                  Group
                </th>
              )}
              {visible.map(({ s, index }) => (
                <th key={s.id} colSpan={heads.length} className={cn(grid.th, "text-[13px] uppercase")} style={headTone(SHIFT_HEAD[index % SHIFT_HEAD.length])}>
                  {s.label}
                </th>
              ))}
              {totalsOnly && (
                <th rowSpan={2} className={cn(grid.th, "uppercase")}>
                  Total
                </th>
              )}
            </tr>
            <tr>
              {visible.map(({ s }) =>
                heads.map((h) => (
                  <th key={`${s.id}-${h}`} className={cn(grid.th, "max-sm:px-1")} title={h === "TO" ? "Total students in the class" : h === "CL" ? "Classroom" : undefined}>
                    {h.toUpperCase()}
                  </th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const major = majorOf.get(row.majorId);
              const faculty = row.facultyId === null ? undefined : facultyOf.get(row.facultyId);
              return (
                <tr key={`${row.majorId}-${row.groupId}`}>
                  {facultySpan[i] > 0 && (
                    <td rowSpan={facultySpan[i]} className={cn(td, "text-sm font-bold")} style={{ ...cellTone(facultyColor(faculty), 16), boxShadow: `inset 4px 0 0 ${facultyColor(faculty)}` }} title={faculty?.label}>
                      {faculty?.code ?? "—"}
                    </td>
                  )}
                  {/* Stays in view while scrolling sideways; a long name wraps. */}
                  <td className={cn(td, "sticky left-0 z-10 bg-card px-3 text-left font-semibold", !byCode && "min-w-36 max-w-56 max-sm:min-w-28")} title={major?.label}>
                    {(byCode ? major?.code : major?.label) ?? "—"}
                  </td>
                  {hasGroups && <td className={cn(td, "font-medium text-primary")}>{row.groupId === null ? "" : (data.class_groups[String(row.groupId)] ?? "")}</td>}
                  {visible.map(({ s, index }) => {
                    const cell = cellOf(row, s.id);
                    const info = classOfRow.get(`${i}|${s.id}`)!;
                    // Each shift has its own soft colour; combined classes are marked more strongly.
                    const shiftColor = SHIFT_HEAD[index % SHIFT_HEAD.length];
                    const tint: CSSProperties = info.tint ? cellTone(info.tint, 18) : cellTone(shiftColor, 7);
                    // Combined classes whose rows sit together are merged like the sheet; otherwise (and while
                    // editing) every row repeats its class's total and room, in the class's tint.
                    const merged = !editing && info.contiguous && info.rows.length > 1;
                    const first = info.rows[0] === i;
                    return (
                      <Fragment key={s.id}>
                        {!totalsOnly && (
                          <>
                            <td className={cn(td, zero(cell.active))} style={tint}>
                              {nf.format(cell.active)}
                              <Female n={cell.female_active} of={cell.active} />
                            </td>
                            <td className={cn(td, cell.unpaid > 0 ? "font-semibold text-danger" : grid.zero)} style={tint}>
                              {nf.format(cell.unpaid)}
                              <Female n={cell.female_unpaid} of={cell.unpaid} />
                            </td>
                          </>
                        )}
                        {(!merged || first) && (
                          <>
                            <td rowSpan={merged ? info.rows.length : undefined} className={cn(td, "text-[15px]", zero(info.total))} style={tint} title={info.rows.length > 1 ? `${info.rows.length} majors in this class` : undefined}>
                              {nf.format(info.total)}
                              <Female n={info.female} of={info.total} />
                            </td>
                            <td rowSpan={merged ? info.rows.length : undefined} className={cn(td, "min-w-16 font-bold max-sm:min-w-12")} style={tint}>
                              {editing ? (
                                <RoomInput
                                  label={`Room: ${major?.label ?? ""}, ${s.label}`}
                                  value={roomOf(row, s.id) ?? ""}
                                  onCommit={(v) => void saveRoom(row, s.id, v)}
                                />
                              ) : (
                                (info.room ?? "")
                              )}
                            </td>
                          </>
                        )}
                      </Fragment>
                    );
                  })}
                  {totalsOnly && <RowTotal cells={data.shifts.map((s) => cellOf(row, s.id))} />}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className={grid.total}>
              <td className={cn(td, "text-[15px]")}>{batchLabel}</td>
              <td className={cn(td, "sticky left-0 z-10 bg-surface-muted text-[15px] text-primary")} title="Active students in all shifts">
                {nf.format(grandActive)}
                <Female n={grandFemale} of={grandActive} />
              </td>
              {hasGroups && <td className={td} />}
              {visible.map(({ s, index }) => {
                const t = totals[index];
                const tone = cellTone(SHIFT_HEAD[index % SHIFT_HEAD.length], 12);
                const figures = totalsOnly ? [[t.active, t.female]] : [[t.active, t.female], [t.unpaid, t.femaleUnpaid], [t.active, t.female]];
                return (
                  <Fragment key={s.id}>
                    {figures.map(([n, girls], j) => (
                      <td key={j} className={cn(td, "text-[15px]")} style={tone}>
                        {nf.format(n)}
                        <Female n={girls} of={n} />
                      </td>
                    ))}
                    <td className={cn(td, "text-[15px]")} style={tone} title="Rooms in use">
                      {nf.format(t.rooms)}
                    </td>
                  </Fragment>
                );
              })}
              {totalsOnly && (
                <td className={cn(td, "text-[15px] text-primary")}>
                  {nf.format(grandActive)}
                  <Female n={grandFemale} of={grandActive} />
                </td>
              )}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

/** One major's active students over every shift. */
function RowTotal({ cells }: { cells: Cell[] }) {
  const active = cells.reduce((sum, c) => sum + c.active, 0);
  return (
    <td className={cn(grid.td, "font-bold")}>
      {nf.format(active)}
      <Female n={cells.reduce((sum, c) => sum + c.female_active, 0)} of={active} />
    </td>
  );
}

/** Room box: saves on Enter or when focus leaves; Escape puts the saved value back. */
function RoomInput({ label, value, onCommit }: { label: string; value: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [synced, setSynced] = useState(value);
  // Follow the saved value when it changes from outside (a failed save puts the old room back).
  if (synced !== value) {
    setSynced(value);
    setDraft(value);
  }
  return (
    <input
      type="text"
      aria-label={label}
      maxLength={20}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => onCommit(draft)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setDraft(value);
      }}
      className="h-8 w-16 max-sm:w-12 rounded border border-border-strong bg-card px-1 text-center font-bold text-fg outline-none focus:border-primary focus:ring-2 focus:ring-primary/30"
    />
  );
}
