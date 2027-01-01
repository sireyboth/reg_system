"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Printer } from "@/components/icons";
import { Button, ErrorState, LoadingSpinner } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { majorDetailApi, monthlyReportApi, type MajorDetail, type MetricKey, type MetricValues, type MonthlyReport } from "./api";
import { percentChange, verdict } from "./metrics";

const nf = new Intl.NumberFormat("en-US");
const moul = "font-[family-name:var(--font-moul)] font-normal leading-[1.9]";
const cell = "border border-[#555] px-1.5 py-1";
const headCell = "border border-[#555] px-1.5 py-1 font-bold";

/** Who the report goes to, from whom, and who signs it. The names are typed on the toolbar. */
const RECIPIENTS = "Top Management and Relevant Offices";
const OFFICES = "Finance · Academic Affairs · Accounting · Student Affairs · Campus Directors · Marketing";
const PREPARED_BY = "Enrollment Unit";
const APPROVED_BY = "Registrar Manager";

/** Figures in the order the report lists them; parts are indented under Active and Drop. */
const ROWS: { key: MetricKey; part?: boolean }[] = [
  { key: "total" },
  { key: "active" },
  { key: "re_enrolled", part: true },
  { key: "transfer", part: true },
  { key: "unpaid", part: true },
  { key: "campus_move_in", part: true },
  { key: "drop" },
  { key: "campus_move_out", part: true },
  { key: "dropout", part: true },
  { key: "deferred", part: true },
  { key: "other" },
  { key: "absent" },
];

const SIGNERS_KEY = "monthly-report.signers";

type Signers = { prepared: string; approved: string };

function useSigners(): [Signers, (s: Signers) => void] {
  const [signers, setSigners] = useState<Signers>({ prepared: "", approved: "" });
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(SIGNERS_KEY) ?? "null") as Signers | null;
      // Read once after mounting, so the server render and the first client render agree.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved) setSigners({ prepared: saved.prepared ?? "", approved: saved.approved ?? "" });
    } catch {
      /* nothing saved */
    }
  }, []);
  const save = (s: Signers) => {
    setSigners(s);
    try {
      window.localStorage.setItem(SIGNERS_KEY, JSON.stringify(s));
    } catch {
      /* private mode: names are kept for this page only */
    }
  };
  return [signers, save];
}

/**
 * Monthly Enrollment Report for top management, on A4 for printing or "Save as PDF": a memo page with
 * the key figures against the month before, then campus, study-year, batch and major tables, signed by
 * the Enrollment Unit (prepared) and the Registrar Manager (approved).
 */
export function ReportPrintView() {
  const params = useSearchParams();
  const router = useRouter();
  const month = params.get("month") ?? "";
  const campusId = params.get("campus_id") ?? "";
  const [signers, setSigners] = useSigners();

  const overview = useRequest((s) => monthlyReportApi.get({ target: month || undefined, campus_id: campusId || undefined }, s), [month, campusId]);
  const target = overview.data?.compare?.target ?? "";
  const detail = useRequest((s) => majorDetailApi.get({ month: target, campus_id: campusId || undefined }, s), [target, campusId], { enabled: !!target });

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`?${next.toString()}`);
  };

  useEffect(() => {
    if (overview.data?.compare) document.title = `Monthly Enrollment Report - ${overview.data.compare.target_label}`;
  }, [overview.data]);

  const ready = overview.data && detail.data;

  return (
    <div className="min-h-dvh bg-[#e5e5e5] text-[#111] print:bg-white">
      <style>{`@media print { @page { size: A4 portrait; margin: 12mm; } :root, html, body { background: #fff !important; color-scheme: light !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } .print-page { break-after: page; box-shadow: none !important; margin: 0 !important; padding: 0 !important; width: auto !important; min-height: 0 !important; } .print-page:last-child { break-after: auto; } tr, .keep { break-inside: avoid; } }`}</style>

      <div className="sticky top-0 z-10 flex flex-wrap items-end gap-3 bg-[#111] px-4 py-2.5 text-white print:hidden">
        <label className="flex flex-col text-[11px] text-white/70">
          Month
          <select className="mt-0.5 rounded bg-white px-2 py-1 text-sm text-[#111]" value={target} onChange={(e) => setParam("month", e.target.value)}>
            {(overview.data?.snapshots ?? []).map((s) => (
              <option key={s.month} value={s.month}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-[11px] text-white/70">
          Campus
          <select className="mt-0.5 rounded bg-white px-2 py-1 text-sm text-[#111]" value={campusId} onChange={(e) => setParam("campus_id", e.target.value)}>
            <option value="">All campuses</option>
            {(overview.data?.filters.campuses ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-[11px] text-white/70">
          Prepared by (name) · {PREPARED_BY}
          <input className="mt-0.5 w-52 rounded bg-white px-2 py-1 text-sm text-[#111]" value={signers.prepared} placeholder="Name" onChange={(e) => setSigners({ ...signers, prepared: e.target.value })} />
        </label>
        <label className="flex flex-col text-[11px] text-white/70">
          Approved by (name) · {APPROVED_BY}
          <input className="mt-0.5 w-52 rounded bg-white px-2 py-1 text-sm text-[#111]" value={signers.approved} placeholder="Name" onChange={(e) => setSigners({ ...signers, approved: e.target.value })} />
        </label>
        <span className="ml-auto text-xs text-white/70">In the print dialog choose &ldquo;Save as PDF&rdquo;.</span>
        <Button size="sm" variant="secondary" leftIcon={Printer} onClick={() => window.print()} disabled={!ready}>
          Print / PDF
        </Button>
      </div>

      {overview.error || detail.error ? (
        <div className="py-20">
          <ErrorState error={overview.error ?? detail.error} onRetry={overview.refetch} />
        </div>
      ) : overview.data && !overview.data.compare ? (
        <p className="py-20 text-center">No months saved yet. Save a month on the Monthly Report page first.</p>
      ) : !ready ? (
        <div className="flex justify-center py-20">
          <LoadingSpinner />
        </div>
      ) : (
        <Report overview={overview.data!} detail={detail.data!} signers={signers} campusLabel={overview.data!.filters.campuses.find((c) => String(c.id) === campusId)?.label ?? "All campuses"} />
      )}
    </div>
  );
}

/* The report ----------------------------------------------------------------------------------- */

function Report({ overview, detail, signers, campusLabel }: { overview: MonthlyReport; detail: MajorDetail; signers: Signers; campusLabel: string }) {
  const compare = overview.compare!;
  const now = compare.base ? compare.target_values : (overview.months.find((m) => m.month === compare.target)?.values ?? overview.months.at(-1)!.values);
  const before = compare.base ? compare.base_values : null;
  const baseLabel = compare.base ? compare.base_label : "";
  const monthLabel = compare.target_label;
  const fullMonth = new Date(`${compare.target}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const metric = Object.fromEntries(overview.metrics.map((m) => [m.key, m])) as Record<MetricKey, MonthlyReport["metrics"][number]>;
  const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="flex flex-col items-center gap-6 py-6 print:block print:p-0">
      {/* Page 1: memo and summary */}
      <Page monthLabel={monthLabel}>
        <Letterhead />
        <div className="mt-1 text-center">
          <p className={`${moul} text-[17px]`}>របាយការណ៍ប្រចាំខែស្តីពីស្ថានភាពនិស្សិត</p>
          <p className="text-[19px] font-extrabold tracking-wide text-[#5c0f0f]">MONTHLY ENROLLMENT REPORT</p>
          <p className="text-[14px] font-semibold">
            {fullMonth} · {campusLabel}
          </p>
        </div>

        <table className="mt-4 w-full text-[13px]">
          <tbody>
            <Memo label="To">
              <strong>{RECIPIENTS}</strong>
              <br />
              <span className="text-[12px] text-[#444]">{OFFICES}</span>
            </Memo>
            <Memo label="From">
              <strong>{PREPARED_BY}</strong>, Registrar Office
            </Memo>
            <Memo label="Subject">
              Monthly Enrollment Report for {fullMonth}
              {before ? `, compared with ${baseLabel}` : ""}
            </Memo>
            <Memo label="Date">{today}</Memo>
          </tbody>
        </table>
        <hr className="my-3 border-[#5c0f0f]" />

        <p className="text-[13px] leading-relaxed">
          The Enrollment Unit respectfully submits the enrollment figures of <strong>{campusLabel.toLowerCase() === "all campuses" ? "all campuses" : campusLabel}</strong> for{" "}
          <strong>{fullMonth}</strong>, taken from the main student lists of the month (Bachelor and Associate). Active students number{" "}
          <strong>{nf.format(now.active)}</strong>
          {before && (
            <>
              {" "}
              ({changeWords(before.active, now.active)} from {baseLabel})
            </>
          )}
          , and <strong>{nf.format(now.drop)}</strong> students left their studies (moved campus, deferred or dropped out)
          {now.active > 0 && <>, a drop rate of <strong>{((now.drop / now.active) * 100).toFixed(2)}%</strong></>}.
        </p>

        <Section title="1. Key figures">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="bg-[#1e3a5f] text-white">
                <th className={`${headCell} text-left`}>Figure</th>
                <th className={headCell}>{before ? baseLabel : "Previous"}</th>
                <th className={headCell}>{monthLabel}</th>
                <th className={headCell}>Change</th>
                <th className={headCell}>Change %</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map(({ key, part }) => (
                <tr key={key} className={part ? "" : "bg-[#eef2f7] font-semibold"}>
                  <td className={`${cell} text-left ${part ? "pl-5" : ""}`}>
                    {metric[key].label} <span className="text-[11px] font-normal text-[#555]">· {metric[key].label_kh}</span>
                  </td>
                  <td className={`${cell} text-right tabular-nums`}>{before ? nf.format(before[key]) : "—"}</td>
                  <td className={`${cell} text-right font-bold tabular-nums`}>{nf.format(now[key])}</td>
                  <ChangeCells metric={key} before={before?.[key]} after={now[key]} />
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[10.5px] text-[#555]">
            Total = Active + Drop out + No status. Active (total) = Active + Re-enrolled + Campus move in + Unpaid + Transferred; transferred in, unpaid and paid students are counted among them. Drop out (total) = Campus moved out + Dropped out + Deferred. No status = no semester record yet, or Retake / Add Subject, Graduated, Other. Green = good news, red = needs attention.
          </p>
          <ExcludedNote items={overview.excluded[compare.target] ?? []} counted={now.total} />
        </Section>

        {before && <Highlights overview={overview} before={before} now={now} />}
        {compare.base && <Movement compare={compare} />}
      </Page>

      {/* Page 2: campuses, study years, batches */}
      <Page monthLabel={monthLabel}>
        <Section title="2. By campus">
          <CampusTable overview={overview} />
        </Section>
        <Section title="3. By year and semester">
          <TermTable detail={detail} />
        </Section>
        <Section title="4. By batch">
          <BatchTable detail={detail} />
        </Section>
      </Page>

      {/* Page 3: majors and signatures */}
      <Page monthLabel={monthLabel}>
        <Section title="5. By faculty and major">
          <MajorTable detail={detail} />
        </Section>
        <Signatures signers={signers} />
      </Page>
    </div>
  );
}

function Page({ monthLabel, children }: { monthLabel: string; children: ReactNode }) {
  return (
    <div className="print-page relative box-border flex min-h-[1123px] w-[794px] flex-col bg-white px-12 pb-14 pt-9 shadow-lg">
      {children}
      <p className="absolute inset-x-12 bottom-5 flex justify-between border-t border-[#ccc] pt-1 text-[10px] text-[#666] print:static print:mt-auto print:pt-2">
        <span>Monthly Enrollment Report · {monthLabel}</span>
        <span>Enrollment Unit · Registrar Office</span>
      </p>
    </div>
  );
}

function Letterhead() {
  return (
    <header className="flex items-start justify-between">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo_wu.webp" alt="" className="h-[74px] w-auto" onError={(e) => (e.currentTarget.style.display = "none")} />
      <div className={`${moul} text-center text-[13px]`}>
        <p>ព្រះរាជាណាចក្រកម្ពុជា</p>
        <p>ជាតិ សាសនា ព្រះមហាក្សត្រ</p>
      </div>
    </header>
  );
}

function Memo({ label, children }: { label: string; children: ReactNode }) {
  return (
    <tr className="align-top">
      <td className="w-20 py-0.5 font-bold">{label}:</td>
      <td className="py-0.5">{children}</td>
    </tr>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="keep mt-4">
      <h2 className="mb-1.5 border-l-4 border-[#8b1a1a] pl-2 text-[14px] font-bold text-[#5c0f0f]">{title}</h2>
      {children}
    </section>
  );
}

function changeWords(before: number, after: number) {
  const change = after - before;
  if (change === 0) return "no change";
  const p = percentChange(before, after);
  return `${change > 0 ? "up" : "down"} ${nf.format(Math.abs(change))}${p !== null ? `, ${Math.abs(p)}%` : ""}`;
}

function ChangeCells({ metric, before, after }: { metric: MetricKey; before: number | undefined; after: number }) {
  if (before === undefined) {
    return (
      <>
        <td className={`${cell} text-center`}>—</td>
        <td className={`${cell} text-center`}>—</td>
      </>
    );
  }
  const change = after - before;
  const v = verdict(metric, change);
  const color = v === "good" ? "text-[#15803d]" : v === "bad" ? "text-[#b91c1c]" : "text-[#666]";
  const p = percentChange(before, after);
  return (
    <>
      <td className={`${cell} text-right font-semibold tabular-nums ${color}`}>{change === 0 ? "0" : `${change > 0 ? "▲ +" : "▼ −"}${nf.format(Math.abs(change))}`}</td>
      <td className={`${cell} text-right font-semibold tabular-nums ${color}`}>{change === 0 ? "0%" : p === null ? "new" : `${p > 0 ? "+" : "−"}${Math.abs(p)}%`}</td>
    </>
  );
}

/** Up to three good-news and three needs-attention sentences, biggest changes first. */
function Highlights({ overview, before, now }: { overview: MonthlyReport; before: MetricValues; now: MetricValues }) {
  const rows = overview.metrics
    .filter((m) => m.key !== "total" && m.key !== "paid")
    .map((m) => ({ m, change: now[m.key] - before[m.key] }))
    .filter((r) => r.change !== 0)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  const good = rows.filter((r) => verdict(r.m.key, r.change) === "good").slice(0, 3);
  const bad = rows.filter((r) => verdict(r.m.key, r.change) === "bad").slice(0, 3);
  const sentence = (r: (typeof rows)[number]) => `${r.m.label} ${changeWords(before[r.m.key], now[r.m.key])} (${nf.format(before[r.m.key])} → ${nf.format(now[r.m.key])}).`;
  if (good.length + bad.length === 0) return null;
  return (
    <Section title="Highlights">
      <div className="grid grid-cols-2 gap-3 text-[12.5px]">
        <div className="rounded border border-[#86efac] bg-[#f0fdf4] p-2.5">
          <p className="mb-1 font-bold text-[#15803d]">Good news</p>
          {good.length ? (
            <ul className="list-disc pl-4">
              {good.map((r) => (
                <li key={r.m.key}>{sentence(r)}</li>
              ))}
            </ul>
          ) : (
            <p className="text-[#555]">None this month.</p>
          )}
        </div>
        <div className="rounded border border-[#fca5a5] bg-[#fef2f2] p-2.5">
          <p className="mb-1 font-bold text-[#b91c1c]">Needs attention</p>
          {bad.length ? (
            <ul className="list-disc pl-4">
              {bad.map((r) => (
                <li key={r.m.key}>{sentence(r)}</li>
              ))}
            </ul>
          ) : (
            <p className="text-[#555]">None this month.</p>
          )}
        </div>
      </div>
    </Section>
  );
}

type Compare = Extract<NonNullable<MonthlyReport["compare"]>, { base: string }>;

function Movement({ compare }: { compare: Compare }) {
  const mv = compare.movement;
  const items = [
    { label: "New in the list", value: mv.joined, color: "#15803d" },
    { label: "Left the list", value: mv.left, color: "#b91c1c" },
    { label: "Changed campus", value: mv.changed_campus, color: "#1d4ed8" },
    { label: "Net change", value: mv.net, color: mv.net >= 0 ? "#15803d" : "#b91c1c", signed: true },
  ];
  return (
    <Section title={`Student movement, ${compare.base_label} → ${compare.target_label}`}>
      <div className="grid grid-cols-4 gap-2 text-center">
        {items.map((i) => (
          <div key={i.label} className="rounded border border-[#ddd] py-2">
            <p className="text-[20px] font-bold tabular-nums" style={{ color: i.color }}>
              {i.signed && i.value > 0 ? "+" : ""}
              {nf.format(i.value)}
            </p>
            <p className="text-[11px] text-[#555]">{i.label}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}

/** "52 registrations in the list: 23 counted (Bachelor and Associate), 29 not counted (Master 12, Doctoral 17)." */
function ExcludedNote({ items, counted }: { items: { label: string; total: number }[]; counted: number }) {
  const left = items.reduce((s, i) => s + i.total, 0);
  if (left === 0) return null;
  return (
    <p className="mt-1 rounded border border-[#fcd34d] bg-[#fffbeb] px-2 py-1 text-[10.5px]">
      The main list holds <strong>{nf.format(counted + left)}</strong> registrations: <strong>{nf.format(counted)}</strong> Bachelor and Associate are counted in this report;{" "}
      <strong>{nf.format(left)}</strong> are not ({items.map((i) => `${i.label} ${nf.format(i.total)}`).join(", ")}).
    </p>
  );
}

/* Tables --------------------------------------------------------------------------------------- */

const TABLE_FIGURES: MetricKey[] = ["active", "re_enrolled", "transfer", "unpaid", "campus_move_in", "drop", "campus_move_out", "dropout", "deferred"];
const SHORT: Record<MetricKey, string> = {
  total: "Total",
  active: "Active",
  re_enrolled: "Re-enroll",
  transfer: "Transfer",
  unpaid: "Unpaid",
  paid: "Paid",
  campus_move_in: "Move in",
  drop: "Drop out",
  campus_move_out: "Move out",
  deferred: "Deferred",
  dropout: "Dropped out",
  other: "No status",
  absent: "Absence",
};

function FigureHead({ first }: { first: string }) {
  return (
    <thead>
      <tr className="text-white">
        <th className={`${headCell} bg-[#5c0f0f] text-left`}>{first}</th>
        {TABLE_FIGURES.map((k) => (
          <th key={k} className={`${headCell} ${k === "active" ? "bg-[#1e3a5f]" : k === "drop" ? "bg-[#8b1a1a]" : ["campus_move_out", "deferred", "dropout"].includes(k) ? "bg-[#b45454]" : "bg-[#3f5f8a]"}`}>
          {SHORT[k]}
          </th>
        ))}
        <th className={`${headCell} bg-[#5c0f0f]`}>Drop %</th>
      </tr>
    </thead>
  );
}

/** A row with no students behind it (a semester not reached yet) has no figures: each shows a dash. */
function FigureRow({ label, values, strong, change }: { label: ReactNode; values: MetricValues; strong?: boolean; change?: MetricValues | null }) {
  return (
    <tr className={strong ? "bg-[#f1d0d0] font-bold" : ""}>
      <td className={`${cell} text-left`}>{label}</td>
      {TABLE_FIGURES.map((k) => (
        <td key={k} className={`${cell} text-right tabular-nums ${k === "active" || k === "drop" ? "font-bold" : ""} ${!values[k] ? "text-[#aaa]" : ""}`}>
          {values[k] === undefined ? "–" : nf.format(values[k])}
          {change && change[k] !== 0 && (
            <span className={`block text-[9.5px] ${verdict(k, change[k]) === "good" ? "text-[#15803d]" : "text-[#b91c1c]"}`}>
              {change[k] > 0 ? "▲" : "▼"}
              {nf.format(Math.abs(change[k]))}
            </span>
          )}
        </td>
      ))}
      <td className={`${cell} text-right tabular-nums`}>{values.active + values.drop > 0 ? `${((values.drop / (values.active + values.drop)) * 100).toFixed(1)}%` : "—"}</td>
    </tr>
  );
}

function add(rows: MetricValues[]): MetricValues {
  const out = {} as MetricValues;
  for (const r of rows) for (const [k, v] of Object.entries(r) as [MetricKey, number][]) out[k] = (out[k] ?? 0) + v;
  return out;
}

function CampusTable({ overview }: { overview: MonthlyReport }) {
  const compare = overview.compare!;
  const campuses = compare.base ? compare.campuses : overview.campuses.map((c) => ({ id: c.id, label: c.label, target: c.months[compare.target], base: null }));
  const diff = (a: MetricValues, b: MetricValues | null) => (b ? (Object.fromEntries(Object.keys(a).map((k) => [k, a[k as MetricKey] - b[k as MetricKey]])) as MetricValues) : null);
  // Not the campuses added together: a student moved to another campus is Move Out at the old one and counts once in the total.
  const totalNow = overview.months.find((m) => m.month === compare.target)?.values ?? (compare.base ? compare.target_values : add(campuses.map((c) => c.target).filter(Boolean) as MetricValues[]));
  const countedTwice = campuses.reduce((n, c) => n + (c.target?.total ?? 0), 0) - totalNow.total;
  const totalBefore = compare.base ? compare.base_values : null;
  return (
    <>
      <table className="w-full border-collapse text-[11.5px]">
        <FigureHead first="Campus" />
        <tbody>
          {campuses.map((c) => c.target && <FigureRow key={c.id} label={c.label} values={c.target} change={diff(c.target, c.base)} />)}
          <FigureRow label="TOTAL" values={totalNow} change={diff(totalNow, totalBefore)} strong />
        </tbody>
      </table>
      {compare.base && <p className="mt-1 text-[10.5px] text-[#555]">Small ▲▼ figures: change from {compare.base_label}.</p>}
      {countedTwice > 0 && (
        <p className="mt-1 text-[10.5px] text-[#555]">
          {countedTwice} {countedTwice === 1 ? "student" : "students"} moved between campuses: Move Out at the old campus, active at the new one, and counted once in TOTAL.
        </p>
      )}
    </>
  );
}

function TermTable({ detail }: { detail: MajorDetail }) {
  const rows = detail.term_cells ?? [];
  const years = detail.year_levels ?? 5;
  const semesters = detail.semesters_per_year ?? 2;
  const of = (y: number | null, s: number | null) => add(rows.filter((r) => (y === null || r.year_level === y) && (s === null || r.semester === s)).map((r) => r.values));
  const body: ReactNode[] = [];
  for (let y = 1; y <= years; y++) {
    for (let s = 1; s <= semesters; s++) body.push(<FigureRow key={`${y}-${s}`} label={`Y${y}S${s}`} values={of(y, s)} />);
    body.push(<FigureRow key={`y${y}`} label={`Year ${y} total`} values={of(y, null)} strong />);
  }
  return (
    <table className="w-full border-collapse text-[11px]">
      <FigureHead first="Year / Semester" />
      <tbody>
        {body}
        <FigureRow label="TOTAL" values={of(null, null)} strong />
      </tbody>
    </table>
  );
}

function BatchTable({ detail }: { detail: MajorDetail }) {
  const rows = detail.batch_cells ?? [];
  const of = (b: number | null) => add(rows.filter((r) => b === null || r.batch_id === b).map((r) => r.values));
  return (
    <table className="w-full border-collapse text-[11.5px]">
      <FigureHead first="Batch" />
      <tbody>
        {(detail.batches ?? []).map((b) => (
          <FigureRow key={b.id} label={b.label} values={of(b.id)} />
        ))}
        <FigureRow label="TOTAL" values={of(null)} strong />
      </tbody>
    </table>
  );
}

function MajorTable({ detail }: { detail: MajorDetail }) {
  const cells = detail.cells ?? [];
  const faculties = (detail.faculties ?? []).filter((f) => (detail.majors ?? []).some((m) => m.faculty_id === f.id));
  const of = (majorIds: number[]) => add(cells.filter((c) => c.major_id !== null && majorIds.includes(c.major_id)).map((c) => c.values));
  return (
    <table className="w-full border-collapse text-[11px]">
      <FigureHead first="Faculty / Major" />
      <tbody>
        {faculties.map((f) => {
          const majors = (detail.majors ?? []).filter((m) => m.faculty_id === f.id);
          return [
            <tr key={`f${f.id}`} className="bg-[#e6e0f0]">
              <td colSpan={TABLE_FIGURES.length + 2} className={`${cell} text-left font-bold`}>
                {f.label}
              </td>
            </tr>,
            ...majors.map((m) => (
              <FigureRow
                key={m.id}
                label={
                  <span className="pl-3">
                    {m.label} <span className="text-[#777]">({m.code})</span>
                  </span>
                }
                values={of([m.id])}
              />
            )),
          ];
        })}
        <FigureRow label="TOTAL" values={of((detail.majors ?? []).map((m) => m.id))} strong />
      </tbody>
    </table>
  );
}

/* Signatures ----------------------------------------------------------------------------------- */

function Signatures({ signers }: { signers: Signers }) {
  const date = new Date();
  return (
    <div className="keep mt-auto grid grid-cols-2 gap-10 pt-10 text-center text-[13px]">
      <Signature khmer="រៀបចំដោយ" role="Prepared by" office={PREPARED_BY} name={signers.prepared} date={date} />
      <Signature khmer="ពិនិត្យ និងឯកភាពដោយ" role="Approved by" office={APPROVED_BY} name={signers.approved} date={date} />
    </div>
  );
}

function Signature({ khmer, role, office, name, date }: { khmer: string; role: string; office: string; name: string; date: Date }) {
  return (
    <div className="flex flex-col items-center">
      <p className="text-[12px]">Phnom Penh, {date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}</p>
      <p className={`${moul} text-[13px]`}>{khmer}</p>
      <p className="font-bold">
        {role}: {office}
      </p>
      <div className="h-20" />
      <p className="w-56 border-t border-dotted border-[#333] pt-1 font-bold">{name || " "}</p>
      <p className="text-[12px] text-[#444]">{office}</p>
    </div>
  );
}
