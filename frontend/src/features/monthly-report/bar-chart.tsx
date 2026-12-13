"use client";

import { Card } from "@/components/ui";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/cn";
import { niceMax } from "./axis";

const nf = new Intl.NumberFormat("en-US");

export type Bar = {
  key: string | number;
  label: string;
  value: number;
  color: string;
  title?: string;
  /** True when an admin picked this bar's colour (so "Back to default" is offered). */
  custom?: boolean;
};

/** Quick picks that read well on both the light and the dark card. */
const PRESETS = ["#dc2626", "#ea580c", "#d97706", "#65a30d", "#059669", "#0891b2", "#2563eb", "#7c3aed", "#c026d3", "#db2777", "#a8336a", "#4b5563"];


export type BarChartProps = {
  title: string;
  color: string;
  bars: Bar[];
  description?: string;
  /** When given, each bar is a button that opens a colour picker; `null` means back to the default colour. */
  onColorChange?: (bar: Bar, color: string | null) => void;
};

/** Column chart with the value on each bar, in the colours given (shaded on the right for depth). */
export function BarChart({ title, color, bars, description, onColorChange }: BarChartProps) {
  const max = niceMax(Math.max(0, ...bars.map((b) => b.value)));
  const ticks = [1, 0.75, 0.5, 0.25, 0].map((t) => Math.round(max * t));
  const total = bars.reduce((s, b) => s + b.value, 0);

  return (
    <Card>
      <div className="flex items-baseline justify-between gap-2">
        {/* Text stays in the theme colour (a dark shift colour would vanish on a dark card); the swatch carries the colour. */}
        <h3 className="flex items-center gap-2 text-[15px] font-bold uppercase tracking-wide">
          <span className="size-2.5 shrink-0 rounded-sm" style={{ background: color }} aria-hidden="true" />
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
              {bars.map((b) => {
                const column = (
                  <>
                    {/* The value sits above the bar, outside its height, so bar tops line up with the gridlines. */}
                    <span
                      className={cn("relative block w-full max-w-11 rounded-t-[3px] shadow-sm", onColorChange && "transition-[filter] group-hover/bar:brightness-110")}
                      style={{
                        height: `${(b.value / max) * 100}%`,
                        minHeight: b.value > 0 ? 3 : onColorChange ? 4 : 1,
                        background: `linear-gradient(90deg, ${b.color} 0%, ${b.color} 62%, color-mix(in srgb, ${b.color} 65%, black) 100%)`,
                      }}
                    >
                      <span
                        className={cn(
                          "absolute bottom-full left-1/2 mb-0.5 -translate-x-1/2 text-[10.5px] font-semibold tabular-nums",
                          b.value > 0 ? "text-fg" : "font-normal text-fg-subtle",
                        )}
                      >
                        {nf.format(b.value)}
                      </span>
                    </span>
                  </>
                );
                const tip = b.title ?? `${b.label}: ${nf.format(b.value)}`;
                if (!onColorChange) {
                  return (
                    <div key={b.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end" title={tip}>
                      {column}
                    </div>
                  );
                }
                return (
                  <Popover key={b.key}>
                    <PopoverTrigger
                      className="group/bar flex h-full min-w-0 flex-1 cursor-pointer flex-col items-center justify-end rounded-sm outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-surface-hover"
                      title={`${tip} · click to change colour`}
                      aria-label={`Change colour: ${b.title ?? b.label}, ${nf.format(b.value)}`}
                    >
                      {column}
                    </PopoverTrigger>
                    <PopoverContent side="top" className="w-64 p-3">
                      <ColorPicker bar={b} chartTitle={title} others={bars} onPick={(c) => onColorChange(b, c)} />
                    </PopoverContent>
                  </Popover>
                );
              })}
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

/**
 * Picker shown when a bar is clicked: "same colour as" another bar in this chart (to group classes,
 * e.g. ACC and BF combined for an exam), quick colours, any colour, or back to the default.
 */
function ColorPicker({ bar, chartTitle, others, onPick }: { bar: Bar; chartTitle: string; others: Bar[]; onPick: (color: string | null) => void }) {
  const current = bar.color.toLowerCase();
  // One swatch per colour used by the other bars, labelled with the bars that use it.
  const groups = new Map<string, string[]>();
  for (const o of others) {
    if (o.key === bar.key) continue;
    const c = o.color.toLowerCase();
    groups.set(c, [...(groups.get(c) ?? []), o.label]);
  }

  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-sm font-semibold">{bar.title ?? bar.label}</p>
        <p className="text-xs text-fg-muted">{chartTitle}</p>
      </div>

      {groups.size > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-fg-muted">Same colour as</p>
          <div className="flex max-h-32 flex-col gap-1 overflow-y-auto">
            {[...groups.entries()].map(([c, labels]) => (
              <button
                key={c}
                type="button"
                onClick={() => onPick(c)}
                className={cn("flex items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs hover:bg-surface-hover", c === current && "bg-surface-active")}
              >
                <span className="size-4 shrink-0 rounded-sm border border-black/10" style={{ background: c }} aria-hidden="true" />
                <span className="truncate">{labels.join(", ")}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <p className="mb-1.5 text-xs font-medium text-fg-muted">Colours</p>
        <div className="grid grid-cols-6 gap-1.5">
          {PRESETS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Colour ${c}`}
              onClick={() => onPick(c)}
              className={cn("h-7 rounded-md border border-black/10 outline-none focus-visible:ring-2 focus-visible:ring-ring", c === current && "ring-2 ring-fg ring-offset-2 ring-offset-popover")}
              style={{ background: c }}
            />
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border pt-2.5">
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
          <input type="color" value={bar.color} onChange={(e) => onPick(e.target.value)} className="h-7 w-9 cursor-pointer rounded border border-border bg-transparent p-0.5" />
          Any colour
        </label>
        {bar.custom && (
          <button type="button" onClick={() => onPick(null)} className="text-xs text-fg-muted underline hover:text-fg">
            Back to default
          </button>
        )}
      </div>
    </div>
  );
}
