import { Card } from "@/components/ui";

const nf = new Intl.NumberFormat("en-US");

export type Bar = { key: string | number; label: string; value: number; color: string; title?: string };

/** Rounds up to a tidy axis maximum: 37 → 40, 148 → 150, 1069 → 1200. */
function niceMax(max: number) {
  if (max <= 5) return 5;
  const pow = 10 ** Math.floor(Math.log10(max));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s * pow >= max) ?? 10;
  return step * pow;
}

/** Column chart with the value on each bar, in the colours given (shaded on the right for depth). */
export function BarChart({ title, color, bars, description }: { title: string; color: string; bars: Bar[]; description?: string }) {
  const max = niceMax(Math.max(0, ...bars.map((b) => b.value)));
  const ticks = [1, 0.75, 0.5, 0.25, 0].map((t) => Math.round(max * t));
  const total = bars.reduce((s, b) => s + b.value, 0);

  return (
    <Card>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[15px] font-bold uppercase tracking-wide" style={{ color }}>
          {title}
        </h3>
        <span className="text-xs text-fg-muted">Total {nf.format(total)}</span>
      </div>
      {description && <p className="text-xs text-fg-muted">{description}</p>}
      <figure role="img" aria-label={`${title}: ${bars.map((b) => `${b.label} ${b.value}`).join(", ")}`} className="mt-4 flex">
        <div aria-hidden="true" className="flex h-52 flex-col justify-between pr-2 text-right text-[10.5px] text-fg-muted">
          {ticks.map((t, i) => (
            <span key={i} className="-translate-y-1/2 leading-none">
              {nf.format(t)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-52">
            <div aria-hidden="true" className="absolute inset-0 flex flex-col justify-between">
              {ticks.map((_, i) => (
                <span key={i} className="border-t border-dashed border-border" />
              ))}
            </div>
            <div className="absolute inset-0 flex items-end gap-[3px] px-1 sm:gap-1.5">
              {bars.map((b) => (
                <div key={b.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end" title={b.title ?? `${b.label}: ${nf.format(b.value)}`}>
                  <span className="mb-0.5 text-[10.5px] font-semibold tabular-nums" style={{ color: b.value > 0 ? b.color : undefined }}>
                    {nf.format(b.value)}
                  </span>
                  <div
                    className="w-full max-w-11 rounded-t-[3px] shadow-sm"
                    style={{
                      height: `${(b.value / max) * 100}%`,
                      minHeight: b.value > 0 ? 3 : 1,
                      background: `linear-gradient(90deg, ${b.color} 0%, ${b.color} 62%, color-mix(in srgb, ${b.color} 65%, black) 100%)`,
                    }}
                  />
                </div>
              ))}
            </div>
          </div>
          <div aria-hidden="true" className="flex gap-[3px] px-1 pt-1.5 sm:gap-1.5">
            {bars.map((b) => (
              // The label ends under the middle of its bar and runs down to the left.
              <span key={b.key} className="relative h-12 min-w-0 flex-1">
                <span className="absolute right-1/2 top-0 origin-top-right -rotate-45 whitespace-nowrap text-[10.5px] text-fg-muted">{b.label}</span>
              </span>
            ))}
          </div>
        </div>
      </figure>
    </Card>
  );
}
