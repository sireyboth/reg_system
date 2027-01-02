"use client";

import { Camera, CircleX, FileText, IdCard, ImageOff, Lock, Printer, QrCode, ShieldCheck, type IconComponent } from "@/components/icons";
import { ErrorState, Skeleton } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { SegmentedTabs, ToneIcon, toneStyle, type Tone } from "@/features/exams/ui";
import { cn } from "@/lib/cn";
import { idCardsApi, type CardDesign, type IdCardFilters } from "./api";
import { ProgramLabel, PROGRAMS } from "./card-program";

type StatFilter = Pick<IdCardFilters, "has_photo" | "card_valid" | "output" | "card_downloaded" | "sign_in_blocked" | "program">;

/**
 * Totals at the top of the ID cards page. Every total except "Total cards" is also a filter: a click shows
 * those students in the list, a second click shows everyone again. The program tabs (Bachelor, Master,
 * PhD) narrow the totals and the list together. `version` changes to reload them.
 */
export function CardStats({ filters, onFilter, version }: { filters: StatFilter; onFilter: (key: keyof StatFilter, value: string) => void; version: number }) {
  const { data: stats, error, refetch } = useRequest((signal) => idCardsApi.stats(filters.program, signal), ["id-card-stats", version, filters.program]);

  if (error && !stats) {
    return <ErrorState compact className="mb-5" title="Could not load the totals" error={error} onRetry={refetch} />;
  }

  const toggle = (key: keyof StatFilter, value: string) => ({
    pressed: filters[key] === value,
    onClick: () => onFilter(key, filters[key] === value ? "" : value),
  });

  const count = (n: number | undefined) => n !== undefined && <span className="ml-1.5 text-xs font-normal text-fg-muted tabular-nums">{n.toLocaleString()}</span>;
  const programs = stats?.programs;

  return (
    <>
      <div role="group" aria-label="Program" className="-mx-3 mb-3 overflow-x-auto px-3 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
        <SegmentedTabs<CardDesign | "all">
          value={filters.program ?? "all"}
          onChange={(id) => onFilter("program", id === "all" ? "" : id)}
          items={[
            { id: "all", label: <span className="whitespace-nowrap">All{count(programs && programs.bachelor + programs.master + programs.phd)}</span> },
            ...PROGRAMS.map(({ id }) => ({ id, label: <span className="whitespace-nowrap"><ProgramLabel program={id} />{count(programs?.[id])}</span> })),
          ]}
        />
      </div>
      {/* Phones: one row to swipe, so the cards stay near the top. Wider: total takes two places, so nine tiles fill two rows. */}
      <section aria-label="ID card totals" className="tab-strip -mx-3 mb-2 flex gap-3 overflow-x-auto px-3 pb-3 sm:-mx-6 sm:px-6 lg:mx-0 lg:mb-5 lg:grid lg:grid-cols-5 lg:overflow-visible lg:p-0">
        {stats ? (
          <>
            <Stat wide icon={IdCard} tone="indigo" label="Total cards" value={stats.total} />
            <Stat icon={Camera} tone="green" label="Photo uploaded" value={stats.uploaded} total={stats.total} {...toggle("has_photo", "1")} />
            <Stat icon={ImageOff} tone="orange" label="No photo yet" value={stats.not_uploaded} total={stats.total} {...toggle("has_photo", "0")} />
            <Stat icon={ShieldCheck} tone="blue" label="Valid cards" value={stats.valid} total={stats.total} {...toggle("card_valid", "1")} />
            <Stat icon={CircleX} tone="rose" label="Expired cards" value={stats.expired} total={stats.total} {...toggle("card_valid", "0")} />
            <Stat icon={Printer} tone="blue" label="Printed" value={stats.printed} total={stats.total} {...toggle("output", "printed")} />
            <Stat icon={FileText} tone="cyan" label="Exported PDF" value={stats.exported} total={stats.total} {...toggle("output", "exported")} />
            <Stat icon={QrCode} tone="purple" label="Downloaded" value={stats.card_downloaded} total={stats.total} {...toggle("card_downloaded", "1")} />
            <Stat icon={Lock} tone="rose" label="Sign-in blocked" value={stats.sign_in_blocked} total={stats.total} {...toggle("sign_in_blocked", "1")} />
          </>
        ) : (
          Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className={cn("h-[86px] min-w-36 shrink-0 rounded-[18px] lg:min-w-0", i === 0 && "lg:col-span-2")} />)
        )}
      </section>
    </>
  );
}

function Stat({
  icon,
  tone,
  label,
  value,
  total,
  wide,
  pressed,
  onClick,
}: {
  icon: IconComponent;
  tone: Tone;
  label: string;
  value: number;
  /** Shows the share of the total. */
  total?: number;
  wide?: boolean;
  pressed?: boolean;
  /** Makes the tile a filter button. */
  onClick?: () => void;
}) {
  const className = cn("idc-glass idc-stat flex min-w-36 shrink-0 items-center justify-between gap-2 p-4 text-left lg:min-w-0", wide && "lg:col-span-2");
  const content = (
    <>
      <span className="min-w-0">
        <span className="block truncate text-[13px] text-fg-muted">{label}</span>
        <span className="mt-1.5 flex items-baseline gap-1.5">
          <span className="text-2xl font-bold leading-none tabular-nums">{value.toLocaleString()}</span>
          {!!total && <span className="text-xs text-fg-muted tabular-nums">{Math.round((value / total) * 100)}%</span>}
        </span>
      </span>
      <ToneIcon icon={icon} tone={tone} className="hidden xl:inline-grid" />
    </>
  );
  return onClick ? (
    <button type="button" aria-pressed={pressed} onClick={onClick} className={className} style={toneStyle(tone)}>
      {content}
    </button>
  ) : (
    <div className={className} style={toneStyle(tone)}>
      {content}
    </div>
  );
}
