"use client";

import { Fragment, useState, type ReactNode } from "react";
import { Button, Card, ConfirmationDialog, EmptyState, ErrorState, Input, PageSkeleton, Select, useToast } from "@/components/ui";
import { ClipboardList, Icon, Trash } from "@/components/icons";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { ActivityModal } from "./activity-modal";
import { awpApi, DEFAULT_YEAR, PRIORITIES, STATUSES, UNIT_ORDER, UNITS, type Activity, type AwpStatus, type QuickInput } from "./api";
import { TransferButtons } from "./transfer-buttons";
import { DatePicker, glassPill, PillMenu, PRIORITY_COLORS, STATUS_COLORS, statusOptions, tint } from "./controls";
import { FocalBar } from "./focal-bar";
import { FILTERS, UnitFigures } from "./unit-figures";
import { AwpShell, Progress, shortDate, StatusBadge, UNIT_COLORS, unitStyle } from "./ui";

const WEIGHT: Record<string, number> = { done: 1, in_progress: 0.5 };

const GROUPINGS = { unit: "Group by section", month: "Group by due month", status: "Group by status", person: "Group by person in charge" };
type GroupBy = keyof typeof GROUPINGS;

const monthName = (month: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

/** The rows under one title per unit, month, status or person, each with its own count and progress. */
function groupRows(rows: Activity[], by: "none" | GroupBy) {
  // The key also sorts the groups; an empty one (no date, no person) goes last.
  const keyOf: Record<"none" | GroupBy, (r: Activity) => string> = {
    none: () => "",
    unit: (r) => String(UNIT_ORDER.indexOf(r.unit)),
    month: (r) => r.due_date?.slice(0, 7) ?? "",
    status: (r) => String(STATUSES.findIndex((s) => s.id === r.status)),
    person: (r) => r.person?.trim() ?? "",
  };
  const titleOf: Record<"none" | GroupBy, (key: string) => string> = {
    none: () => "",
    unit: (key) => UNITS[UNIT_ORDER[Number(key)]],
    month: (key) => (key ? monthName(key) : "No due date yet"),
    status: (key) => STATUSES[Number(key)]?.label ?? "",
    person: (key) => key || "No person in charge yet",
  };
  const groups = new Map<string, Activity[]>();
  for (const row of rows) groups.set(keyOf[by](row), [...(groups.get(keyOf[by](row)) ?? []), row]);
  const entries = [...groups.entries()].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));

  return entries.map(([key, list]) => {
    const counted = list.filter((r) => !r.heading);
    return {
      key,
      title: titleOf[by](key),
      rows: by === "month" ? [...list].sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? "")) : list,
      counted: counted.length,
      percent: counted.length ? Math.round((100 * counted.reduce((sum, r) => sum + (WEIGHT[r.status ?? ""] ?? 0), 0)) / counted.length) : 0,
      overdue: counted.filter((r) => r.overdue).length,
    };
  });
}

const priorityOptions = PRIORITIES.map((p) => ({ value: p, label: p, color: PRIORITY_COLORS[p] }));

/** The period, typed straight into the table: saved on Enter or when leaving the box; Escape undoes. */
function DaysInput({ label, value, onSave }: { label: string; value: number | null; onSave: (days: number) => void }) {
  const [draft, setDraft] = useState(value?.toString() ?? "");
  const reset = () => setDraft(value?.toString() ?? "");
  const save = () => {
    const days = Number(draft);
    if (draft === "" || !Number.isInteger(days) || days < 0 || days > 1500) return reset();
    if (days !== value) onSave(days);
  };

  return (
    <input
      aria-label={label}
      inputMode="numeric"
      maxLength={4}
      value={draft}
      placeholder="—"
      onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") reset();
      }}
      className="h-8 w-14 rounded-lg border border-border bg-surface text-center text-xs font-semibold text-fg shadow-sm focus:border-primary focus:outline-2 focus:outline-primary/40"
    />
  );
}

/** The same pill as the buttons, for people who may only read. */
function Chip({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span style={tint(color)} className={cn(glassPill, "pointer-events-none h-6 px-2.5 shadow-none")}>
      {children}
    </span>
  );
}

/** With a unit: that unit's own part, editable by its members. Without: the combined plan, read-only for everyone. */
export function PlanView({ unit }: { unit?: number }) {
  const { user } = useAuth();
  const [year, setYear] = useState(DEFAULT_YEAR);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  // Combined page only: which units are put together, and how the rows are grouped.
  const [picked, setPicked] = useState<number[]>(Object.keys(UNITS).map(Number));
  const [groupBy, setGroupBy] = useState<GroupBy>("unit");
  const [editing, setEditing] = useState<Activity | "new" | null>(null);
  const request = useRequest((signal) => awpApi.plan(year, unit, signal), ["awp-plan", year, unit]);
  const toast = useToast();
  const [removing, setRemoving] = useState<Activity | null>(null);
  const focals = useRequest((signal) => awpApi.focals(signal), ["awp-focals"]).data ?? [];
  const focalOf = (n: number) => focals.find((f) => f.unit === n)?.name;
  const canEdit = !!unit && (!!user?.is_super || !!user?.awp_units?.includes(unit));
  const rows = request.data?.data ?? [];
  const change = async (r: Activity, input: QuickInput) => {
    try {
      await awpApi.quick(r.id, input);
      request.refetch();
    } catch (e) {
      toast.error("Could not save", { description: getErrorMessage(e) });
    }
  };
  const isMineNow = (r: Activity) => r.needs_action && r.person_user_id === Number(user?.id);
  const term = search.trim().toLowerCase();
  const filtering = term !== "" || status !== "all";
  // While filtering, headings are left out: only the activities that match.
  // Grouping by anything but the unit mixes the units, so headings are left out.
  const regrouped = !unit && groupBy !== "unit";
  const matches = (r: Activity) => FILTERS[status].test(r) && `${r.wbs} ${r.name} ${r.person ?? ""}`.toLowerCase().includes(term);
  const inUnits = unit ? rows : rows.filter((r) => picked.includes(r.unit));
  const shown = !filtering && !regrouped ? inUnits : inUnits.filter((r) => !r.heading && matches(r));
  const assigned = (request.data?.assigned ?? []).filter((r) => !filtering || matches(r));
  const groups = groupRows(shown, unit ? "none" : groupBy);

  return (
    <AwpShell
      title={unit ? UNITS[unit] : `Work Plan ${year}`}
      description={unit ? (canEdit ? "Your part of the plan. Click a row to change it." : "Read only: you are not a member of this team.") : "The whole plan. Read only: each team changes its own page."}
      year={year}
      onYear={setYear}
      actions={
        <>
          <TransferButtons year={year} unit={unit} canImport={unit ? canEdit : !!user?.is_super || !!user?.awp_units?.length} onImported={request.refetch} />
          {canEdit && <Button onClick={() => setEditing("new")}>Add activity</Button>}
        </>
      }
    >
      {unit && <FocalBar unit={unit} />}
      {unit && request.data && <UnitFigures unit={unit} rows={rows} filter={status} onFilter={setStatus} />}
      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <Input id="awp-search" aria-label="Search" placeholder="Search activity, number or person" value={search} onChange={(e) => setSearch(e.target.value)} containerClassName="sm:w-80" />
        <Select
          aria-label="Status"
          className="sm:w-48"
          value={status}
          onValueChange={setStatus}
          options={Object.entries(FILTERS).map(([value, f]) => ({ value, label: f.label }))}
        />
      </div>
      {!unit && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-sm text-fg-muted">Show:</span>
          {UNIT_ORDER.map((n) => {
            const name = UNITS[n];
            const on = picked.includes(n);
            return (
              <Button key={n} size="sm" variant="outline" aria-pressed={on} title={name} style={on ? { backgroundColor: UNIT_COLORS[n], borderColor: UNIT_COLORS[n], color: "#fff" } : { borderColor: UNIT_COLORS[n] }} onClick={() => setPicked((p) => (on ? p.filter((x) => x !== n) : [...p, n]))}>
                {name}
              </Button>
            );
          })}
          <Select
            aria-label="Group by"
            className="w-full sm:w-56" containerClassName="w-full sm:ml-auto sm:w-auto"
            value={groupBy}
            onValueChange={(v) => setGroupBy(v as GroupBy)}
            options={Object.entries(GROUPINGS).map(([value, label]) => ({ value, label }))}
          />
        </div>
      )}
      {request.error ? (
        <ErrorState onRetry={request.refetch} />
      ) : !request.data ? (
        <PageSkeleton />
      ) : shown.length === 0 && assigned.length === 0 ? (
        <EmptyState icon={ClipboardList} title="No activities" description={rows.length ? "Nothing matches what is chosen." : `There is no plan for ${year} yet.`} />
      ) : (
        <Card flush className="idc-glass overflow-hidden">
          <div className={cn("overflow-auto sm:max-h-[70dvh]", request.loading && "opacity-60")}>
            <table className="dt-stack w-full text-sm sm:min-w-[1040px]">
              <thead className="sticky top-0 z-10 bg-[color-mix(in_srgb,var(--surface)_80%,transparent)] text-left text-[11px] uppercase tracking-wide text-fg-muted backdrop-blur-xl">
                <tr>
                  {["WBS", "Activity", "Person", "Priority", "Status", "Expense", "Start", "Days", "Due", "Complete", ...(canEdit ? [""] : [])].map((h) => (
                    <th key={h} data-plain className="px-1.5 py-2.5 font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <Fragment key={group.key}>
                    {/* A unit's title is solid in its colour; month, status and person titles mix units. */}
                    {group.title && (
                      <tr className={cn("border-t-2 border-border", groupBy === "unit" && !unit ? "bg-(--unit) text-white [&_span]:text-white" : "bg-primary-soft")} style={groupBy === "unit" && !unit ? unitStyle(UNIT_ORDER[Number(group.key)]) : undefined}>
                        <th colSpan={canEdit ? 11 : 10} className="text-left text-sm font-bold sm:px-3 sm:py-2">
                          {group.title}
                          <span className="ml-2 font-normal text-fg-muted">
                            {groupBy === "unit" && !unit && focalOf(UNIT_ORDER[Number(group.key)]) && `Focal: ${focalOf(UNIT_ORDER[Number(group.key)])} · `}
                            {group.counted} activities · {group.percent}% complete{group.overdue > 0 && ` · ${group.overdue} overdue`}
                          </span>
                        </th>
                      </tr>
                    )}
                    {group.rows.map((r) => {
                      // Main activities (headings) are solid bands, the unit's own title darkest; "1.1.1" rows stay light.
                      const main = r.wbs.split(".").length === 1;
                      const solid = isMineNow(r);
                      return (
                  <tr
                    key={r.id}
                    style={unitStyle(r.unit)}
                    // Dark red: the signed-in person is in charge and has to act.
                    className={cn(
                      "border-t border-border/60 transition-colors max-sm:border-l-[6px] max-sm:border-l-(--unit)",
                      solid && "text-white [&_.text-danger]:text-white [&_[role=progressbar]]:bg-white/30 [&_[role=progressbar]+span]:text-white [&_p]:text-white",
                      r.heading && "font-bold [&_td]:py-2.5",
                      isMineNow(r)
                        ? "bg-[#7f1d1d]"
                        : r.heading
                          ? main ? "bg-[color-mix(in_srgb,var(--unit)_22%,transparent)] uppercase" : "bg-[color-mix(in_srgb,var(--unit)_12%,transparent)]"
                          : "hover:bg-[color-mix(in_srgb,var(--unit)_8%,transparent)]",
                    )}
                  >
                    <td className="px-1.5 py-1.5 sm:border-l-[6px] sm:border-l-(--unit)">
                      <span className={cn("inline-block rounded-md px-1.5 text-xs font-bold leading-5 tabular-nums", r.heading ? "bg-white text-black" : "bg-(--unit) text-white")}>{r.wbs}</span>
                    </td>
                    <td className="min-w-44 px-1.5 py-1.5">
                      {canEdit ? (
                        <button type="button" title="Click to edit" onClick={() => setEditing(r)} className="cursor-pointer text-left hover:text-primary hover:underline">{r.name}</button>
                      ) : (
                        r.name
                      )}
                      {r.concern_note && <p className="text-xs font-normal text-warning-soft-fg">{r.concern_note}</p>}
                    </td>
                    <td data-label={r.person ? "Person" : undefined} className="px-1.5 py-1.5">{r.person}</td>
                    <td data-label={r.priority || (canEdit && !r.heading) ? "Priority" : undefined} className="px-1.5 py-1.5">
                      {canEdit && !r.heading ? (
                        <PillMenu label={`Priority of ${r.wbs}`} value={r.priority ?? ""} options={priorityOptions} className="w-28 px-2" onChange={(priority) => void change(r, { priority })} />
                      ) : (
                        r.priority && <Chip color={PRIORITY_COLORS[r.priority]}>{r.priority}</Chip>
                      )}
                    </td>
                    <td data-label={r.status ? "Status" : undefined} className="px-1.5 py-1.5">
                      {canEdit && r.status ? (
                        <PillMenu label={`Status of ${r.wbs}`} value={r.status} options={statusOptions} className="w-32 px-2" onChange={(status) => void change(r, { status: status as AwpStatus })} />
                      ) : (
                        r.status && <Chip color={STATUS_COLORS[r.status]}>{STATUSES.find((o) => o.id === r.status)?.label}</Chip>
                      )}
                    </td>
                    <td data-label={r.expense ? "Expense" : undefined} className="px-1.5 py-1.5">{r.expense}</td>
                    <td data-label={r.start_date || (canEdit && !r.heading) ? "Start" : undefined} className="whitespace-nowrap px-1.5 py-1.5">
                      {canEdit && !r.heading ? <DatePicker label={`Start of ${r.wbs}`} value={r.start_date ?? ""} onChange={(start_date) => void change(r, { start_date })} /> : shortDate(r.start_date)}
                    </td>
                    <td data-label={r.duration_days || (canEdit && !r.heading) ? "Days" : undefined} className="px-1.5 py-1.5 tabular-nums">
                      {canEdit && !r.heading ? <DaysInput key={`${r.id}-${r.duration_days}`} label={`Days of ${r.wbs}`} value={r.duration_days} onSave={(duration_days) => void change(r, { duration_days })} /> : r.duration_days}
                    </td>
                    <td data-label={r.due_date ? "Due" : undefined} className={cn("whitespace-nowrap px-1.5 py-1.5", r.overdue && "font-semibold text-danger")}>
                      {canEdit && !r.heading && r.start_date ? (
                        <DatePicker label={`Due date of ${r.wbs}`} value={r.due_date ?? ""} min={r.start_date} onChange={(due_date) => void change(r, { due_date })} className={r.overdue ? "ring-2 ring-danger" : undefined} />
                      ) : (
                        shortDate(r.due_date)
                      )}
                    </td>
                    <td className="w-24 px-1.5 py-1.5"><Progress percent={r.percent} color={solid ? "#fff" : UNIT_COLORS[r.unit]} /></td>
                    {canEdit && (
                      <td data-actions className="bg-[color-mix(in_srgb,var(--surface)_88%,transparent)] px-1.5 py-1.5 text-right max-sm:bg-transparent sm:sticky sm:right-0 sm:backdrop-blur-md">
                        <button type="button" aria-label={`Delete ${r.wbs}`} style={tint("#e11d48")} className={glassPill} onClick={() => setRemoving(r)}>
                          <Icon icon={Trash} size={13} /> Delete
                        </button>
                      </td>
                    )}
                  </tr>
                      );
                    })}
                  </Fragment>
                ))}
                {assigned.length > 0 && (
                  <>
                    <tr className="border-t-4 border-border bg-warning-soft text-warning-soft-fg">
                      <th colSpan={canEdit ? 11 : 10} className="text-left text-sm font-bold sm:px-3 sm:py-2">
                        Given to our team by other units
                        <span className="ml-2 font-normal">{assigned.length} activities · changed by the unit that owns them</span>
                      </th>
                    </tr>
                    {assigned.map((r) => (
                      <tr key={r.id} style={unitStyle(r.unit)} className="border-t border-border">
                        <td className="border-l-[6px] border-l-(--unit) px-1.5 py-1.5 font-bold tabular-nums">{r.wbs}</td>
                        <td className="px-1.5 py-1.5">
                          {r.name}
                          <p className="text-xs text-fg-muted">From {UNITS[r.unit]}</p>
                          {r.concern_note && <p className="text-xs text-warning-soft-fg">{r.concern_note}</p>}
                        </td>
                        <td data-label={r.person ? "Person" : undefined} className="px-1.5 py-1.5">{r.person}</td>
                        <td data-label={r.priority ? "Priority" : undefined} className="px-1.5 py-1.5">{r.priority}</td>
                        <td data-label={r.status ? "Status" : undefined} className="px-1.5 py-1.5">{r.status && <StatusBadge status={r.status} />}</td>
                        <td data-label={r.expense ? "Expense" : undefined} className="px-1.5 py-1.5">{r.expense}</td>
                        <td data-label={r.start_date ? "Start" : undefined} className="whitespace-nowrap px-1.5 py-1.5">{shortDate(r.start_date)}</td>
                        <td data-label={r.duration_days ? "Days" : undefined} className="px-1.5 py-1.5 tabular-nums">{r.duration_days}</td>
                        <td data-label={r.due_date ? "Due" : undefined} className={cn("whitespace-nowrap px-1.5 py-1.5", r.overdue && "font-semibold text-danger")}>{shortDate(r.due_date)}</td>
                        <td className="w-24 px-1.5 py-1.5"><Progress percent={r.percent} color={UNIT_COLORS[r.unit]} /></td>
                        {canEdit && <td />}
                      </tr>
                    ))}
                  </>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <ConfirmationDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        tone="danger"
        title="Delete this row?"
        description={removing && `${removing.wbs} ${removing.name} is removed from the plan.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!removing) return;
          await awpApi.remove(removing.id);
          toast.success("Deleted");
          request.refetch();
        }}
      />
      {editing && unit && (
        <ActivityModal
          year={year}
          unit={unit}
          row={editing === "new" ? null : editing}
          headings={rows.filter((r) => r.heading)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            request.refetch();
          }}
        />
      )}
    </AwpShell>
  );
}
