import { ArrowDown, ArrowUp, Icon, Minus, type IconComponent } from "@/components/icons";
import { Card } from "@/components/ui";
import { cn } from "@/lib/cn";
import { CardHeading, ToneIcon, toneColor, toneStyle, type Tone } from "@/features/exams/ui";
import type { Compared, Count, Figures } from "./api";

export const nf = new Intl.NumberFormat("en-US");

/** 0 = all students, 1 = female students: the index into a Count. */
export type Sex = 0 | 1;

export const pick = (count: Count | undefined, sex: Sex) => (count ? count[sex] : null);
export const value = (figures: Figures | null, key: string, sex: Sex) => pick(figures?.[key], sex);
export const show = (n: number | null) => (n === null ? "—" : nf.format(n));

/** ▲ / ▼ since the period before. Green is good news; `inverse` marks figures where a rise is bad. */
export function Delta({ now, before, inverse = false, percent = false }: { now: number | null; before: number | null; inverse?: boolean; percent?: boolean }) {
  if (now === null || before === null) return <span className="text-fg-subtle">—</span>;
  const diff = now - before;
  const good = diff > 0 !== inverse;
  const share = percent && before > 0 && diff !== 0 ? ` (${Math.abs(Math.round((diff / before) * 1000) / 10)}%)` : "";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 whitespace-nowrap text-xs font-semibold tabular-nums",
        diff === 0 ? "text-fg-muted" : good ? "text-success" : "text-danger",
      )}
    >
      <Icon icon={diff === 0 ? Minus : diff > 0 ? ArrowUp : ArrowDown} size={13} />
      {diff === 0 ? "No change" : `${nf.format(Math.abs(diff))}${share}`}
    </span>
  );
}

/** One headline figure: icon, number, change since the period before, and its female students. */
export function Kpi({ icon, tone, label, hint, data, figure, sex, inverse }: { icon: IconComponent; tone: Tone; label: string; hint: string; data: Compared; figure: string; sex: Sex; inverse?: boolean }) {
  const now = value(data.current, figure, sex);
  const female = value(data.current, figure, 1);
  const all = value(data.current, figure, 0);
  return (
    <div className="exam-stat exam-rise p-4" style={toneStyle(tone)}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-medium text-fg-muted">{label}</p>
        <ToneIcon icon={icon} tone={tone} />
      </div>
      <p className="text-[26px] max-sm:mt-1 sm:-mt-1 sm:text-[30px] font-bold leading-none tracking-tight tabular-nums">{show(now)}</p>
      <p className="mt-2">
        <Delta now={now} before={value(data.previous, figure, sex)} inverse={inverse} percent />
      </p>
      <p className="mt-2 border-t border-border pt-2 text-xs text-fg-muted">
        {sex === 1 ? `All students: ${show(all)}` : female === null ? hint : `♀ ${nf.format(female)} female${all ? ` · ${Math.round((female / all) * 100)}%` : ""}`}
      </p>
    </div>
  );
}

export type Part = { key: string; label: string; icon: IconComponent; tone: Tone };

/** A total broken into its parts: icon, bar, count, female and change for each. */
export function Breakup({ title, icon, tone, description, parts, data, sex, inverse }: { title: string; icon: IconComponent; tone: Tone; description?: string; parts: Part[]; data: Compared; sex: Sex; inverse?: boolean }) {
  const total = parts.reduce((sum, p) => sum + (value(data.current, p.key, sex) ?? 0), 0);
  const unknown = parts.every((p) => value(data.current, p.key, sex) === null);
  return (
    <Card title={<CardHeading icon={icon} tone={tone}>{title}</CardHeading>} description={description}>
      <ul className="flex flex-col gap-3">
        {parts.map((p) => {
          const now = value(data.current, p.key, sex);
          const female = value(data.current, p.key, 1);
          return (
            <li key={p.key} className="flex items-center gap-3">
              <ToneIcon icon={p.icon} tone={p.tone} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-medium">{p.label}</span>
                  <span className="text-sm font-bold tabular-nums">{show(now)}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-active">
                  <div className="h-full rounded-full" style={{ width: `${total && now ? (now / total) * 100 : 0}%`, background: toneColor[p.tone] }} />
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-xs text-fg-muted">
                  <span>{sex === 0 && female !== null ? `♀ ${nf.format(female)}` : ""}</span>
                  <Delta now={now} before={value(data.previous, p.key, sex)} inverse={inverse} />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 flex justify-between border-t border-border pt-3 text-sm font-semibold">
        Total <span className="tabular-nums">{unknown ? "—" : nf.format(total)}</span>
      </p>
    </Card>
  );
}
