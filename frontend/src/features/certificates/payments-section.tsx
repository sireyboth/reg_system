"use client";

import { Wallet } from "@/components/icons";
import { Button, Card, Checkbox } from "@/components/ui";
import { semesterLabel } from "./api";

/**
 * One checkbox per semester, a row per year: Semester I | Semester II. paid_through is calculated by the server
 * (the highest semester N where 1..N are all ticked), never typed.
 */
export function PaymentSection({
  paid,
  onChange,
  semesters,
  paidThrough,
}: {
  paid: number[];
  onChange: (next: number[]) => void;
  /** 4 for Associate, 8 for Bachelor. */
  semesters: number;
  paidThrough: number;
}) {
  const set = new Set(paid);
  const toggle = (no: number, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(no);
    else next.delete(no);
    onChange([...next].sort((a, b) => a - b));
  };
  const toggleYear = (year: number, on: boolean) => {
    const next = new Set(set);
    for (const no of [year * 2 - 1, year * 2]) {
      if (on) next.add(no);
      else next.delete(no);
    }
    onChange([...next].sort((a, b) => a - b));
  };

  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <Wallet className="size-4 text-fg-muted" aria-hidden="true" /> Payment
        </span>
      }
      description={`Tick every semester that is paid in the school system. Paid through: ${paidThrough ? semesterLabel(paidThrough) : "none yet"}.`}
    >
      <div className="flex flex-col divide-y divide-border">
        {Array.from({ length: semesters / 2 }, (_, i) => i + 1).map((year) => {
          const both = set.has(year * 2 - 1) && set.has(year * 2);
          return (
            <div key={year} className="grid grid-cols-[4.5rem_1fr_1fr_auto] items-center gap-3 py-2.5 first:pt-0 last:pb-0">
              <span className="text-sm font-semibold">Year {year}</span>
              {[1, 2].map((s) => {
                const no = (year - 1) * 2 + s;
                return <Checkbox key={no} label={`Semester ${s === 1 ? "I" : "II"} (${semesterLabel(no)})`} checked={set.has(no)} onCheckedChange={(on) => toggle(no, on)} />;
              })}
              <Button type="button" size="sm" variant="ghost" onClick={() => toggleYear(year, !both)}>
                {both ? "Clear year" : "Tick all"}
              </Button>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
