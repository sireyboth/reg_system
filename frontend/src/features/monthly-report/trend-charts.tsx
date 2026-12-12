import { cn } from "@/lib/cn";

const nf = new Intl.NumberFormat("en-US");

export type LineSeries = { key: string; label: string; color: string; values: (number | null)[]; dashed?: boolean };

function niceMax(max: number) {
  if (max <= 5) return 5;
  const pow = 10 ** Math.floor(Math.log10(max));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s * pow >= max) ?? 10;
  return step * pow;
}

/**
 * Line chart for a few series over the same labels (months, days...). Each point shows its value on
 * hover; the last point of each line is labelled. Missing values (null) break the line.
 */
export function LineChart({ labels, series, height = 240, showPointValues = false }: { labels: string[]; series: LineSeries[]; height?: number; showPointValues?: boolean }) {
  const W = 820;
  const H = height;
  const pad = { l: 44, r: 56, t: 16, b: 30 };
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values.map((v) => v ?? 0))));
  const x = (i: number) => pad.l + (labels.length <= 1 ? (W - pad.l - pad.r) / 2 : (i * (W - pad.l - pad.r)) / (labels.length - 1));
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(max * t));
  // Thin out x labels so they never overlap.
  const every = Math.max(1, Math.ceil(labels.length / 12));

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={series.map((s) => `${s.label}: ${s.values.map((v, i) => `${labels[i]} ${v ?? "none"}`).join(", ")}`).join("; ")}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeDasharray="3 4" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--fg-muted)">
              {nf.format(t)}
            </text>
          </g>
        ))}
        {labels.map((l, i) =>
          i % every === 0 || i === labels.length - 1 ? (
            <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--fg-muted)">
              {l}
            </text>
          ) : null,
        )}
        {series.map((s) => {
          const path = s.values
            .map((v, i) => (v === null ? null : `${i === 0 || s.values[i - 1] === null ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`))
            .filter(Boolean)
            .join(" ");
          const lastIndex = s.values.findLastIndex((v) => v !== null);
          return (
            <g key={s.key}>
              <path d={path} fill="none" stroke={s.color} strokeWidth={2.5} strokeLinejoin="round" strokeDasharray={s.dashed ? "6 5" : undefined} />
              {s.values.map((v, i) =>
                v === null ? null : (
                  <g key={i}>
                    <circle cx={x(i)} cy={y(v)} r={labels.length > 20 ? 2.5 : 4} fill="var(--surface)" stroke={s.color} strokeWidth={2}>
                      <title>{`${s.label}, ${labels[i]}: ${nf.format(v)}`}</title>
                    </circle>
                    {showPointValues && labels.length <= 14 && i !== lastIndex && (
                      <text x={x(i)} y={y(v) - 9} textAnchor="middle" fontSize="10.5" fill={s.color} fontWeight={600}>
                        {nf.format(v)}
                      </text>
                    )}
                  </g>
                ),
              )}
              {lastIndex >= 0 && (
                <text x={x(lastIndex) + 8} y={y(s.values[lastIndex]!) + 4} fontSize="12" fontWeight={700} fill={s.color}>
                  {nf.format(s.values[lastIndex]!)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
        {series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span className={cn("inline-block h-0.5 w-5", s.dashed && "border-t-2 border-dashed bg-transparent")} style={s.dashed ? { borderColor: s.color } : { background: s.color, height: 3 }} aria-hidden="true" />
            {s.label}
          </span>
        ))}
      </p>
    </div>
  );
}

export type DivergingRow = { key: string; label: string; percent: number | null; change: number; good: "good" | "bad" | "none" };

/**
 * One row per figure: the % change as a bar growing right (increase) or left (decrease), green when the
 * change is good news and red when it needs attention.
 */
export function DivergingBars({ rows }: { rows: DivergingRow[] }) {
  const limit = Math.max(10, ...rows.map((r) => Math.abs(r.percent ?? 0)));
  return (
    <div className="flex flex-col gap-1.5">
      <div aria-hidden="true" className="grid grid-cols-[9rem_1fr_1fr_5.5rem] text-[11px] text-fg-muted">
        <span />
        <span className="pr-2 text-right">◀ Decrease</span>
        <span className="pl-2">Increase ▶</span>
        <span />
      </div>
      {rows.map((r) => {
        const width = r.percent === null ? 0 : (Math.abs(r.percent) / limit) * 100;
        const color = r.good === "good" ? "var(--chart-green)" : r.good === "bad" ? "var(--chart-rose)" : "var(--chart-grey)";
        const text = r.percent === null ? (r.change > 0 ? "new" : "—") : `${r.percent > 0 ? "+" : r.percent < 0 ? "−" : ""}${Math.abs(r.percent)}%`;
        return (
          <div key={r.key} className="grid grid-cols-[9rem_1fr_1fr_5.5rem] items-center text-sm" title={`${r.label}: ${r.change >= 0 ? "+" : "−"}${nf.format(Math.abs(r.change))} students`}>
            <span className="truncate pr-2 font-medium">{r.label}</span>
            <span className="flex h-5 justify-end border-r border-border-strong pr-px">
              {r.percent !== null && r.percent < 0 && <span className="h-full rounded-l" style={{ width: `${width}%`, background: color }} />}
            </span>
            <span className="flex h-5 pl-px">
              {r.percent !== null && r.percent > 0 && <span className="h-full rounded-r" style={{ width: `${width}%`, background: color }} />}
            </span>
            <span
              className={cn(
                "text-right text-[13px] font-bold tabular-nums",
                r.good === "good" ? "text-success" : r.good === "bad" ? "text-danger" : "text-fg-muted",
              )}
            >
              {text}
            </span>
          </div>
        );
      })}
    </div>
  );
}
