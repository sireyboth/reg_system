"use client";

import { useState } from "react";
import { Printer, RefreshCw } from "@/components/icons";
import { Button, ButtonLink, Card, ErrorState, FitWidth, Input, PageContainer, PageHeader, Skeleton } from "@/components/ui";
import { ChoiceSelect } from "@/features/students/shared";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { dailyApi, type DailyFilters } from "./api";
import { DailyBoard } from "./daily-board";
import { DailySheet, DAILY_WIDTH, scopeLabel } from "./daily-sheet";
import { TelegramCard } from "./telegram-card";
import { TodayReport } from "./today-report";

/** The daily record of a month, for one batch or campus if asked. */
export function DailyView() {
  const { can } = useAuth();
  const [filters, setFilters] = useState<DailyFilters>({});
  const { data, loading, error, refetch } = useRequest((signal) => dailyApi.daily(filters, signal), filters);
  const query = new URLSearchParams(Object.entries(filters).filter((e): e is [string, string] => Boolean(e[1]))).toString();

  return (
    <PageContainer width="full">
      <PageHeader
        title="Daily Record"
        titleInTabs
        description="New registrations, students coming in and going out, day by day."
        actions={
          data ? (
            <>
              <Button variant="outline" leftIcon={RefreshCw} loading={loading} loadingText="Updating…" onClick={() => refetch()}>
                Update data
              </Button>
              <ButtonLink href={`/monthly-report/daily/print${query ? `?${query}` : ""}`} leftIcon={Printer}>
                Print / PDF
              </ButtonLink>
            </>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-5">
        <Card>
          <div className="grid gap-4 sm:grid-cols-3">
            <Input id="ds-month" type="month" label="Month" value={filters.month ?? data?.month ?? ""} max={data?.today.slice(0, 7)} onChange={(e) => setFilters((f) => ({ ...f, month: e.target.value || undefined }))} />
            <ChoiceSelect
              id="ds-batch"
              label="Batch"
              emptyLabel="All batches"
              value={filters.batch_id ?? ""}
              onChange={(v) => setFilters((f) => ({ ...f, batch_id: v || undefined }))}
              options={(data?.batches ?? []).map((b) => ({ value: String(b.id), label: b.label }))}
            />
            <ChoiceSelect
              id="ds-campus"
              label="Campus"
              emptyLabel="All campuses"
              value={filters.campus_id ?? ""}
              onChange={(v) => setFilters((f) => ({ ...f, campus_id: v || undefined }))}
              options={(data?.campus_options ?? []).map((c) => ({ value: String(c.id), label: c.label }))}
            />
          </div>
        </Card>
        {data && <DailyBoard data={data} />}
        <TodayReport batchId={filters.batch_id} campusId={filters.campus_id} startOpen />
        {can("monthly-report.update") && <TelegramCard />}
        {error && !data ? (
          <Card>
            <ErrorState error={error} onRetry={refetch} />
          </Card>
        ) : !data ? (
          <Skeleton className="h-[600px] rounded-xl" />
        ) : (
          <div className={cn("transition-opacity", loading && "opacity-60")}>
            <FitWidth width={DAILY_WIDTH}>
              <DailySheet data={data} scope={scopeLabel(data, filters.batch_id, filters.campus_id)} />
            </FitWidth>
          </div>
        )}
      </div>
    </PageContainer>
  );
}
