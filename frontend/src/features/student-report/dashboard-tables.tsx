import { Card, EmptyState } from "@/components/ui";
import { ChartColumn, Table, type IconComponent } from "@/components/icons";
import { CardHeading, toneColor, type Tone } from "@/features/exams/ui";
import type { DashboardData, GroupFigures } from "./api";
import { Delta, nf, show, value, type Sex } from "./dashboard-parts";

/** Columns shared by the detail tables: figure key, heading, whether a rise is bad news. */
const COLUMNS = [
  { key: "active", label: "Active", inverse: false },
  { key: "paid", label: "Paid", inverse: false },
  { key: "unpaid", label: "Unpaid", inverse: true },
  { key: "new_total", label: "New", inverse: false },
  { key: "left_total", label: "Drop-out", inverse: true },
];

const th = "px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-fg-muted first:text-left";
const td = "border-t border-border px-3 py-2 text-right tabular-nums first:text-left";

function FigureCells({ current, previous, sex }: { current: GroupFigures["current"]; previous: GroupFigures["previous"]; sex: Sex }) {
  return (
    <>
      {COLUMNS.map((c) => {
        const now = value(current, c.key, sex);
        return (
          <td key={c.key} className={td}>
            <span className="block font-semibold">{show(now)}</span>
            <Delta now={now} before={value(previous, c.key, sex)} inverse={c.inverse} />
          </td>
        );
      })}
      {sex === 0 && <td className={td}>{show(value(current, "active", 1))}</td>}
    </>
  );
}

function Head({ first, sex }: { first: string; sex: Sex }) {
  return (
    <thead className="bg-surface-muted">
      <tr>
        <th className={th}>{first}</th>
        {COLUMNS.map((c) => (
          <th key={c.key} className={th}>
            {c.label}
          </th>
        ))}
        {sex === 0 && <th className={th}>♀ Active</th>}
      </tr>
    </thead>
  );
}

/** Every figure of each campus, batch, major or shift. Clicking a name filters the whole report to it. */
export function GroupTable({ first, groups, total, sex, onSelect }: { first: string; groups: GroupFigures[]; total?: Pick<DashboardData, "current" | "previous">; sex: Sex; onSelect?: (id: number) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <Head first={first} sex={sex} />
        <tbody>
          {groups.map((g) => (
            <tr key={g.id} className="hover:bg-surface-hover">
              <td className={td}>
                {onSelect && g.id > 0 ? (
                  <button type="button" className="text-left font-medium hover:underline" onClick={() => onSelect(g.id)}>
                    {g.label}
                  </button>
                ) : (
                  <span className="font-medium">{g.label}</span>
                )}
              </td>
              <FigureCells current={g.current} previous={g.previous} sex={sex} />
            </tr>
          ))}
          {total && (
            <tr className="bg-surface-muted font-bold">
              <td className={td}>Total</td>
              <FigureCells current={total.current} previous={total.previous} sex={sex} />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Each period with its change from the one before it, newest first. */
export function PeriodTable({ trend, sex }: { trend: DashboardData["trend"]; sex: Sex }) {
  return (
    <Card flush title={<CardHeading icon={Table} tone="indigo">Period by period</CardHeading>} description="Each row is compared with the row below it.">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <Head first="Period" sex={sex} />
          <tbody>
            {trend
              .map((t, i) => (
                <tr key={t.key} className="hover:bg-surface-hover">
                  <td className={td}>
                    <span className="font-medium">{t.label}</span>
                  </td>
                  <FigureCells current={t.values} previous={trend[i - 1]?.values ?? null} sex={sex} />
                </tr>
              ))
              .reverse()}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Active students per group: paid and unpaid stacked, with the period before as a thin bar below. */
function ActiveBars({ groups, sex }: { groups: GroupFigures[]; sex: Sex }) {
  const max = Math.max(1, ...groups.flatMap((g) => [value(g.current, "active", sex) ?? 0, value(g.previous, "active", sex) ?? 0]));
  const width = (n: number | null) => `${((n ?? 0) / max) * 100}%`;
  const legend = [
    { label: "Paid", color: toneColor.green },
    { label: "Unpaid", color: toneColor.orange },
    { label: "Period before", color: "var(--chart-grey)" },
  ];
  return (
    <>
      <ul className="flex flex-col gap-3">
        {groups.map((g) => {
          const active = value(g.current, "active", sex);
          const before = value(g.previous, "active", sex);
          return (
            <li key={g.id} className="grid grid-cols-[minmax(0,10rem)_1fr_5.5rem] items-center gap-3 text-sm">
              <span className="truncate font-medium" title={g.label}>
                {g.label}
              </span>
              <span title={`${g.label}: ${show(active)} active, ${show(value(g.current, "unpaid", sex))} unpaid, ${show(before)} before`}>
                <span className="flex h-4 overflow-hidden rounded">
                  <span style={{ width: width(value(g.current, "paid", sex)), background: toneColor.green }} />
                  <span style={{ width: width(value(g.current, "unpaid", sex)), background: toneColor.orange }} />
                </span>
                {g.previous && <span className="mt-0.5 block h-1.5 rounded" style={{ width: width(before), background: "var(--chart-grey)" }} />}
              </span>
              <span className="text-right">
                <span className="block font-bold tabular-nums">{show(active)}</span>
                <Delta now={active} before={before} />
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 flex flex-wrap gap-4 text-xs text-fg-muted">
        {legend.map((l) => (
          <span key={l.label} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: l.color }} aria-hidden="true" />
            {l.label}
          </span>
        ))}
      </p>
    </>
  );
}

/** One breakdown (by campus, batch, major or shift): the graph, then every figure. */
export function Breakdown({ name, icon, tone, groups, data, sex, onSelect }: { name: string; icon: IconComponent; tone: Tone; groups: GroupFigures[]; data: DashboardData; sex: Sex; onSelect: (id: number) => void }) {
  if (groups.length === 0) {
    return (
      <Card>
        <EmptyState title="No students match" description="Clear a filter to see figures here." />
      </Card>
    );
  }
  const total = nf.format(groups.length);
  return (
    <div className="flex flex-col gap-5">
      <Card title={<CardHeading icon={ChartColumn} tone={tone}>Active students by {name.toLowerCase()}</CardHeading>} description={`${total} in this view`}>
        <ActiveBars groups={groups} sex={sex} />
      </Card>
      <Card flush title={<CardHeading icon={icon} tone={tone}>Details by {name.toLowerCase()}</CardHeading>} description={`Click a ${name.toLowerCase()} to see only its students.`}>
        <GroupTable first={name} groups={groups} total={data} sex={sex} onSelect={onSelect} />
      </Card>
    </div>
  );
}
