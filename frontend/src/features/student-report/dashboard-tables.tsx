import { Card, EmptyState } from "@/components/ui";
import { Female } from "@/components/female";
import { ChartColumn, Table, type IconComponent } from "@/components/icons";
import { CardHeading, toneColor, type Tone } from "@/features/exams/ui";
import { cellTone, reportTable as rt } from "@/components/report-table";
import type { DashboardData, GroupFigures } from "./api";
import { Delta, nf, show, value, type Sex } from "./dashboard-parts";

/** Columns shared by the detail tables: figure key, heading, whether a rise is bad news. */
const COLUMNS = [
  { key: "active", color: "#2563eb", label: "Active", inverse: false },
  { key: "paid", color: "#16a34a", label: "Paid", inverse: false },
  { key: "unpaid", color: "#d97706", label: "Unpaid", inverse: true },
  { key: "new_total", color: "#9333ea", label: "New", inverse: false },
  { key: "left_total", color: "#e11d48", label: "Drop-out", inverse: true },
];

const { th, td } = rt;

function FigureCells({ current, previous, sex }: { current: GroupFigures["current"]; previous: GroupFigures["previous"]; sex: Sex }) {
  return (
    <>
      {COLUMNS.map((c) => {
        const now = value(current, c.key, sex);
        return (
          <td key={c.key} className={td} style={cellTone(c.color, 6)}>
            <span className="block font-semibold">{show(now)}</span>
            {sex === 0 && <Female n={value(current, c.key, 1)} of={now} />}
            <Delta now={now} before={value(previous, c.key, sex)} inverse={c.inverse} />
          </td>
        );
      })}
    </>
  );
}

function Head({ first }: { first: string }) {
  return (
    <thead>
      <tr>
        <th className={th}>{first}</th>
        {COLUMNS.map((c) => (
          <th key={c.key} className={th} style={cellTone(c.color, 14)}>
            {c.label}
          </th>
        ))}
      </tr>
    </thead>
  );
}

/** Every figure of each campus, batch, major or shift. Clicking a name filters the whole report to it. */
export function GroupTable({ first, groups, total, sex, onSelect }: { first: string; groups: GroupFigures[]; total?: Pick<DashboardData, "current" | "previous">; sex: Sex; onSelect?: (id: number) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className={rt.table}>
        <Head first={first} />
        <tbody>
          {groups.map((g) => (
            <tr key={g.id} className={rt.tr}>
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
            <tr className={rt.total}>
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
    <Card flush title={<CardHeading icon={Table} tone="indigo">Period by period</CardHeading>}>
      <div className="overflow-x-auto">
        <table className={rt.table}>
          <Head first="Period" />
          <tbody>
            {trend
              .map((t, i) => (
                <tr key={t.key} className={rt.tr}>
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
      <Card flush title={<CardHeading icon={icon} tone={tone}>Details by {name.toLowerCase()}</CardHeading>}>
        <GroupTable first={name} groups={groups} total={data} sex={sex} onSelect={onSelect} />
      </Card>
    </div>
  );
}
