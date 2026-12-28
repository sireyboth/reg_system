"use client";

import { Fragment, useState } from "react";
import { Button, Card, ConfirmationDialog, EmptyState, ErrorState, IconButton, Input, PageSkeleton, Select, useToast } from "@/components/ui";
import { ClipboardList, Pencil, Trash } from "@/components/icons";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { ActivityModal } from "./activity-modal";
import { awpApi, DEFAULT_YEAR, PRIORITIES, STATUSES, UNIT_ORDER, UNITS, type Activity, type AwpStatus } from "./api";
import { TransferButtons } from "./transfer-buttons";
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

/** A browser select: a unit has hundreds of rows, too many for the styled one in every cell. */
function CellSelect({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-8 rounded-md border border-border bg-surface px-1.5 text-xs text-fg">
      {!value && <option value="">—</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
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
  const change = async (r: Activity, input: { priority?: string; status?: AwpStatus }) => {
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
            className="ml-auto w-56"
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
        <Card flush>
          <div className={cn("max-h-[70dvh] overflow-auto", request.loading && "opacity-60")}>
            <table className="w-full min-w-[1180px] text-sm">
              <thead className="sticky top-0 z-10 bg-surface-muted text-left text-xs uppercase text-fg-muted">
                <tr>
                  {["WBS", "Activity", "Person", "Priority", "Status", "Expense", "Start", "Days", "Due", "Complete", ...(canEdit ? ["Actions"] : [])].map((h) => (
                    <th key={h} className="px-3 py-2 font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <Fragment key={group.key}>
                    {/* A unit's title is solid in its colour; month, status and person titles mix units. */}
                    {group.title && (
                      <tr className={cn("border-t-2 border-border", groupBy === "unit" && !unit ? "bg-(--unit) text-white [&_span]:text-white" : "bg-primary-soft")} style={groupBy === "unit" && !unit ? unitStyle(UNIT_ORDER[Number(group.key)]) : undefined}>
                        <th colSpan={canEdit ? 11 : 10} className="px-3 py-2 text-left text-sm font-bold">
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
                      const solid = r.heading || isMineNow(r);
                      return (
                  <tr
                    key={r.id}
                    style={unitStyle(r.unit)}
                    // Dark red: the signed-in person is in charge and has to act.
                    className={cn(
                      "border-t border-border",
                      solid && "text-white [&_.text-danger]:text-white [&_[role=progressbar]]:bg-white/30 [&_[role=progressbar]+span]:text-white [&_button:hover]:text-white [&_p]:text-white",
                      r.heading && "border-t-4 border-t-surface text-[15px] font-bold [&_td]:py-2.5",
                      isMineNow(r)
                        ? "bg-[#7f1d1d]"
                        : r.heading
                          ? main ? "bg-[color-mix(in_srgb,var(--unit)_60%,black)] uppercase" : "bg-(--unit)"
                          : "bg-[color-mix(in_srgb,var(--unit)_5%,transparent)] even:bg-[color-mix(in_srgb,var(--unit)_10%,transparent)] hover:bg-[color-mix(in_srgb,var(--unit)_20%,transparent)]",
                    )}
                  >
                    <td className="border-l-[6px] border-l-(--unit) px-3 py-1.5">
                      <span className={cn("inline-block rounded-md px-1.5 text-xs font-bold leading-5 tabular-nums", r.heading ? "bg-white text-black" : "bg-(--unit) text-white")}>{r.wbs}</span>
                    </td>
                    <td className="px-3 py-1.5">
                      {canEdit ? (
                        <button type="button" onClick={() => setEditing(r)} className="text-left hover:text-primary hover:underline">{r.name}</button>
                      ) : (
                        r.name
                      )}
                      {r.concern_note && <p className="text-xs font-normal text-warning-soft-fg">{r.concern_note}</p>}
                    </td>
                    <td className="px-3 py-1.5">{r.person}</td>
                    <td className="px-3 py-1.5">
                      {canEdit && !r.heading ? (
                        <CellSelect label={`Priority of ${r.wbs}`} value={r.priority ?? ""} options={PRIORITIES.map((p) => ({ value: p, label: p }))} onChange={(priority) => void change(r, { priority })} />
                      ) : (
                        r.priority
                      )}
                    </td>
                    <td className="px-3 py-1.5">
                      {canEdit && r.status ? (
                        <CellSelect label={`Status of ${r.wbs}`} value={r.status} options={STATUSES.map((o) => ({ value: o.id, label: o.label }))} onChange={(status) => void change(r, { status: status as AwpStatus })} />
                      ) : (
                        r.status && <StatusBadge status={r.status} />
                      )}
                    </td>
                    <td className="px-3 py-1.5">{r.expense}</td>
                    <td className="whitespace-nowrap px-3 py-1.5">{shortDate(r.start_date)}</td>
                    <td className="px-3 py-1.5 tabular-nums">{r.duration_days}</td>
                    <td className={cn("whitespace-nowrap px-3 py-1.5", r.overdue && "font-semibold text-danger")}>{shortDate(r.due_date)}</td>
                    <td className="w-40 px-3 py-1.5"><Progress percent={r.percent} color={solid ? "#fff" : UNIT_COLORS[r.unit]} /></td>
                    {canEdit && (
                      <td className="whitespace-nowrap px-3 py-1.5">
                        <IconButton icon={Pencil} label={`Edit ${r.wbs}`} size="sm" onClick={() => setEditing(r)} />
                        <IconButton icon={Trash} label={`Delete ${r.wbs}`} variant="danger" size="sm" onClick={() => setRemoving(r)} />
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
                      <th colSpan={canEdit ? 11 : 10} className="px-3 py-2 text-left text-sm font-bold">
                        Given to our team by other units
                        <span className="ml-2 font-normal">{assigned.length} activities · changed by the unit that owns them</span>
                      </th>
                    </tr>
                    {assigned.map((r) => (
                      <tr key={r.id} style={unitStyle(r.unit)} className="border-t border-border">
                        <td className="border-l-[6px] border-l-(--unit) px-3 py-1.5 font-bold tabular-nums">{r.wbs}</td>
                        <td className="px-3 py-1.5">
                          {r.name}
                          <p className="text-xs text-fg-muted">From {UNITS[r.unit]}</p>
                          {r.concern_note && <p className="text-xs text-warning-soft-fg">{r.concern_note}</p>}
                        </td>
                        <td className="px-3 py-1.5">{r.person}</td>
                        <td className="px-3 py-1.5">{r.priority}</td>
                        <td className="px-3 py-1.5">{r.status && <StatusBadge status={r.status} />}</td>
                        <td className="px-3 py-1.5">{r.expense}</td>
                        <td className="whitespace-nowrap px-3 py-1.5">{shortDate(r.start_date)}</td>
                        <td className="px-3 py-1.5 tabular-nums">{r.duration_days}</td>
                        <td className={cn("whitespace-nowrap px-3 py-1.5", r.overdue && "font-semibold text-danger")}>{shortDate(r.due_date)}</td>
                        <td className="w-40 px-3 py-1.5"><Progress percent={r.percent} color={UNIT_COLORS[r.unit]} /></td>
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
