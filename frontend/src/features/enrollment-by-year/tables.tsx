"use client";

import { BAND_COLORS, cellTone, reportTable as t } from "@/components/report-table";
import { EmptyState } from "@/components/ui";
import { cn } from "@/lib/cn";
import { type ByYear, type GroupName, type Pair, type Section, type TermCell } from "./api";

const nf = new Intl.NumberFormat("en-US");

const GROUPS: { id: GroupName; label: string }[] = [
  { id: "campus", label: "Campus" },
  { id: "major", label: "Major" },
  { id: "shift", label: "Shift" },
  { id: "batch", label: "Batch" },
];

/** A count with its female students under it. */
function Figure({ value }: { value: Pair }) {
  if (value[0] === 0) return <span className="text-fg-subtle">–</span>;
  return (
    <>
      <span className="block font-semibold">{nf.format(value[0])}</span>
      <span className="block text-xs font-normal text-fg-muted">♀ {nf.format(value[1])}</span>
    </>
  );
}

/** Gap from `before` to `now`: the number and the share of `before`. */
function Gap({ before, now }: { before: number; now: number }) {
  const diff = now - before;
  if (before === 0) return null;
  return (
    <span className={cn("text-xs font-semibold", diff === 0 ? "text-fg-muted" : diff < 0 ? "text-danger" : "text-success")}>
      {diff === 0 ? "0%" : `${diff > 0 ? "+" : "−"}${nf.format(Math.abs(diff))} (${Math.round((Math.abs(diff) / before) * 1000) / 10}%)`}
    </span>
  );
}

export function NowTable({ data, section, group }: { data: ByYear; section: Section; group: GroupName }) {
  const years = Array.from({ length: data.year_levels }, (_, i) => i);
  const rows = section.groups[group];
  if (rows.length === 0) return <EmptyState title="No students match" description="Clear a filter." />;
  return (
    <div className={t.wrap}>
      <table className={t.table}>
        <thead>
          <tr>
            <th className={t.th}>{GROUPS.find((g) => g.id === group)!.label}</th>
            {years.map((y) => (
              <th key={y} className={t.th} style={cellTone(BAND_COLORS[y % BAND_COLORS.length], 14)}>
                Year {y + 1}
              </th>
            ))}
            <th className={t.th}>Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={t.tr}>
              <td className={t.td}>{r.label}</td>
              {years.map((y) => (
                <td key={y} className={t.td} style={cellTone(BAND_COLORS[y % BAND_COLORS.length], 6)}>
                  <Figure value={r.years[y]} />
                </td>
              ))}
              <td className={cn(t.td, "bg-tile-blue/40")}>
                <Figure value={r.total} />
              </td>
            </tr>
          ))}
          <tr className={t.total}>
            <td className={t.td}>Total</td>
            {years.map((y) => (
              <td key={y} className={t.td}>
                <Figure value={section.now.years[y]} />
              </td>
            ))}
            <td className={t.td}>
              <Figure value={section.now.total} />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export type Step = "semester" | "year";

/** Each batch from its first recorded semester to its latest, with the gap at every step. */
export function ProgressTable({ data, section, step, female, showOlder }: { data: ByYear; section: Section; step: Step; female: boolean; showOlder: boolean }) {
  // By year = the count at the first semester of each year.
  const columns = data.terms.map((label, i) => ({ label, i })).filter((c) => step === "semester" || c.i % data.semesters_per_year === 0);
  const sex = female ? 1 : 0;
  const count = (cell: TermCell) => (cell ? cell[sex] : null);
  // Semesters no batch has reached are left out.
  const used = columns.filter((c) => section.batches.some((b) => b.terms[c.i]));
  // Only batches with a student studying or dropped.
  const rows = section.batches.filter((b) => (showOlder || !b.older) && b.terms.some(Boolean));
  if (used.length === 0) return <EmptyState title="No semester records" description="Nothing to compare yet." />;

  return (
    <div className={t.wrap}>
      <table className={t.table}>
        <thead>
          <tr>
            <th className={t.th}>Batch</th>
            {used.map((c) => (
              <th key={c.label} className={t.th} style={cellTone(BAND_COLORS[(Number(c.label[1]) - 1) % BAND_COLORS.length], 14)}>
                {step === "year" ? `Year ${c.label[1]}` : c.label}
              </th>
            ))}
            <th className={t.th}>Start → Latest</th>
            <th className={t.th}>Dropped</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => {
            const reached = used.map((c) => count(b.terms[c.i])).filter((n): n is number => n !== null);
            const start = reached[0] ?? 0;
            const latest = reached.at(-1) ?? 0;
            const dropped = b.terms.reduce((sum, cell) => sum + (cell ? cell[sex + 2] : 0), 0);
            return (
              <tr key={b.id} className={t.tr}>
                <td className={t.td}>{b.label}</td>
                {used.map((c, k) => {
                  const now = count(b.terms[c.i]);
                  const before = k > 0 ? count(b.terms[used[k - 1].i]) : null;
                  return (
                    <td key={c.label} className={t.td} style={cellTone(BAND_COLORS[(Number(c.label[1]) - 1) % BAND_COLORS.length], 6)}>
                      {now === null ? (
                        <span className="text-fg-subtle">–</span>
                      ) : (
                        <>
                          <span className="block font-semibold">{nf.format(now)}</span>
                          {!female && <span className="block text-xs text-fg-muted">♀ {nf.format(b.terms[c.i]![1])}</span>}
                          {before !== null && <Gap before={before} now={now} />}
                        </>
                      )}
                    </td>
                  );
                })}
                <td className={cn(t.td, "bg-tile-blue/40")}>
                  <span className="block font-semibold">
                    {nf.format(start)} → {nf.format(latest)}
                  </span>
                  <Gap before={start} now={latest} />
                </td>
                <td className={cn(t.td, dropped > 0 && "font-semibold text-danger")}>{nf.format(dropped)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
