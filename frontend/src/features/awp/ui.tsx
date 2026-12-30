"use client";

import type { CSSProperties, ReactNode } from "react";
import { Badge, PageContainer, PageHeader, Select } from "@/components/ui";
import { useExamAccent } from "@/features/exams/ui";
import { STATUSES, YEARS, type AwpStatus } from "./api";

// One colour per unit, used everywhere its activities show. All dark enough for white text,
// and no red: dark red is kept for "you have to act on this".
export const UNIT_COLORS: Record<number, string> = { 1: "#1d4ed8", 3: "#6d28d9", 4: "#be185d", 5: "#047857", 6: "#b45309" };

/** Sets --unit, so classes can tint with the unit's colour in light and dark mode. */
export const unitStyle = (unit: number) => ({ "--unit": UNIT_COLORS[unit] }) as CSSProperties;

export function AwpShell({ title, description, year, onYear, actions, children }: { title: string; description: string; year: number; onYear: (year: number) => void; actions?: ReactNode; children: ReactNode }) {
  useExamAccent();
  return (
    <PageContainer width="full" className="relative isolate min-h-[calc(100dvh-var(--topbar-height))]">
      {/* The same soft glow as the attendance and ID card pages, behind the frosted cards. */}
      <div className="idc-backdrop print:hidden" aria-hidden="true">
        <div />
      </div>
      <PageHeader
        eyebrow="REG-AWP"
        title={title}
        description={description}
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Select aria-label="Plan year" className="w-28" value={String(year)} onValueChange={(v) => onYear(Number(v))} options={YEARS.map((y) => ({ value: String(y), label: String(y) }))} />
            {actions}
          </div>
        }
      />
      {children}
    </PageContainer>
  );
}

export function StatusBadge({ status }: { status: AwpStatus }) {
  const s = STATUSES.find((x) => x.id === status)!;
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function Progress({ percent, color }: { percent: number; color?: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 min-w-16 flex-1 overflow-hidden rounded-full bg-surface-muted" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%`, backgroundColor: color }} />
      </div>
      <span className="w-10 text-right text-xs tabular-nums text-fg-muted">{percent}%</span>
    </div>
  );
}

export const shortDate = (date: string | null) =>
  date ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`)) : "";
