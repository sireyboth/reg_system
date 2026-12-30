"use client";

import { Card, ErrorState, Skeleton } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { FitWidth } from "@/features/monthly-statistics/statistics-view";
import { studentReportApi } from "./api";
import { REPORT_WIDTH, ReportSheet } from "./report-sheet";

/** The registrar's sheet of one month, exactly as it prints (on a grey desk). */
export function OfficialSheet({ month }: { month: string }) {
  const { data, loading, error, refetch } = useRequest((signal) => studentReportApi.get(month, signal), { month });

  if (error && !data) {
    return (
      <Card>
        <ErrorState error={error} onRetry={refetch} />
      </Card>
    );
  }
  if (!data?.month) return <Skeleton className="h-[900px] rounded-xl" />;

  return (
    <div className={cn("rounded-xl bg-[#d9d9d9] p-3 transition-opacity sm:p-6", loading && "opacity-60")}>
      <FitWidth width={REPORT_WIDTH}>
        <ReportSheet data={data} />
      </FitWidth>
    </div>
  );
}
