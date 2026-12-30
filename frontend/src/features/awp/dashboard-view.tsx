"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Card, ErrorState, PageSkeleton } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { awpApi, DEFAULT_YEAR } from "./api";
import { GanttChart } from "./gantt-chart";
import { MembersModal } from "./members-modal";
import { AwpShell, Progress, UNIT_COLORS, unitStyle } from "./ui";

export function AwpDashboardView() {
  const { user } = useAuth();
  const [year, setYear] = useState(DEFAULT_YEAR);
  const [members, setMembers] = useState(false);
  const request = useRequest((signal) => awpApi.summary(year, signal), ["awp-summary", year]);
  const focals = useRequest((signal) => awpApi.focals(signal), ["awp-focals"]);
  const all = request.data?.all;
  const cards: [string, string | number, string?][] = all
    ? [["Total activities", all.total], ["Done", all.done, "text-success-soft-fg"], ["In progress", all.in_progress, "text-info-soft-fg"], ["Not yet start", all.not_started], ["On hold", all.on_hold], ["Overdue", all.overdue, "text-danger"]]
    : [];

  return (
    <AwpShell
      title={`${year} Annual Plan Dashboard`}
      description="Summary of the whole plan, then the Gantt chart. Figures update from each team's page."
      year={year}
      onYear={setYear}
      actions={user?.is_super ? <Button variant="outline" onClick={() => setMembers(true)}>Team members</Button> : undefined}
    >
      {request.error ? (
        <ErrorState onRetry={request.refetch} />
      ) : !request.data || !all ? (
        <PageSkeleton />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {cards.map(([label, value, tone]) => (
              <Card key={label}>
                <p className="text-xs text-fg-muted">{label}</p>
                <p className={cn("text-2xl font-bold tabular-nums", tone)}>{value}</p>
              </Card>
            ))}
          </div>
          <Card title={`Overall complete: ${all.percent}%`} className="mb-4">
            <Progress percent={all.percent} />
          </Card>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {request.data.units.map((u) => (
              <Link key={u.unit} href={`/awp/unit/${u.unit}`} style={unitStyle(u.unit)} className="block rounded-xl focus-visible:outline-2">
                <Card title={u.name} className="h-full border-t-[6px] border-t-(--unit) bg-[color-mix(in_srgb,var(--unit)_9%,var(--surface))] transition-colors hover:border-(--unit)">
                  <p className="mb-2 text-sm">
                    Focal: <span className="font-semibold">{focals.data?.find((f) => f.unit === u.unit)?.name ?? "not set yet"}</span>
                  </p>
                  <Progress percent={u.percent} color={UNIT_COLORS[u.unit]} />
                  <p className="mt-2 text-sm text-fg-muted">
                    {u.total} activities · {u.done} done · {u.in_progress} in progress
                  </p>
                  <p className="text-sm">
                    <span className={u.overdue ? "font-semibold text-danger" : "text-fg-muted"}>{u.overdue} overdue</span>
                    <span className="text-fg-muted"> · {u.due_soon} due in 30 days</span>
                  </p>
                </Card>
              </Link>
            ))}
          </div>
        </>
      )}
      <GanttChart year={year} />
      {members && <MembersModal onClose={() => setMembers(false)} />}
    </AwpShell>
  );
}
