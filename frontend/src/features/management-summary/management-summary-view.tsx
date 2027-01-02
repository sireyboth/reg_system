"use client";

import Link from "next/link";
import { useState } from "react";
import { FileSpreadsheet, Printer } from "@/components/icons";
import { Button, ButtonLink, Card, EmptyState, ErrorState, PageContainer, PageHeader, Skeleton, useToast } from "@/components/ui";
import { ChoiceSelect } from "@/features/students/shared";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { summaryApi, type SummaryFilters } from "./api";
import { SummarySheet } from "./sheet";

/** The Monthly Summary Report for management: pick the month and campus, then print or export. */
export function ManagementSummaryView() {
  const { can } = useAuth();
  const toast = useToast();
  const [filters, setFilters] = useState<SummaryFilters>({});
  const { data, loading, error, refetch } = useRequest((signal) => summaryApi.get(filters, signal), filters);
  const excel = useAsyncAction(() => summaryApi.export(filters), {
    onError: (err) => toast.error("Could not export the Excel file", { description: getErrorMessage(err) }),
  });
  const set = (key: keyof SummaryFilters) => (value: string) => setFilters((f) => ({ ...f, [key]: value || undefined }));
  const query = new URLSearchParams(Object.entries(filters).filter((e): e is [string, string] => Boolean(e[1]))).toString();

  return (
    <PageContainer width="full">
      <PageHeader
        title="Management Summary"
        titleInTabs
        description="Monthly summary for management: a page for each campus, then all campuses."
        actions={
          data?.month ? (
            <>
              {can("monthly-report.export") && (
                <Button variant="outline" leftIcon={FileSpreadsheet} loading={excel.pending} loadingText="Exporting…" onClick={() => void excel.run()}>
                  Excel
                </Button>
              )}
              <ButtonLink href={`/monthly-report/management/print${query ? `?${query}` : ""}`} leftIcon={Printer}>
                Print / PDF
              </ButtonLink>
            </>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-5">
        <Card>
          <div className="grid grid-cols-2 gap-3 sm:max-w-md">
            <ChoiceSelect id="ms-month" label="Month" emptyLabel="Latest saved month" value={filters.month ?? ""} onChange={set("month")} options={(data?.months ?? []).map((m) => ({ value: m.month, label: m.label }))} />
            <ChoiceSelect id="ms-campus" label="Campus" emptyLabel="All campuses" value={filters.campus_id ?? ""} onChange={set("campus_id")} options={(data?.campuses ?? []).map((c) => ({ value: String(c.id), label: c.label }))} />
          </div>
        </Card>

        {error && !data ? (
          <Card>
            <ErrorState error={error} onRetry={refetch} />
          </Card>
        ) : !data ? (
          <Skeleton className="h-[600px] rounded-xl" />
        ) : !data.month ? (
          <Card>
            <EmptyState title="No month saved yet" description="Press “Update” on the Monthly Report page first." action={<Link href="/monthly-report" className="underline">Open Monthly Report</Link>} />
          </Card>
        ) : (
          <div className={cn("flex flex-col gap-5 transition-opacity", loading && "opacity-60")}>
            {data.sheets.map((page) => (
              <div key={page.campus_label} className="overflow-x-auto rounded-xl border border-border bg-white shadow-xs">
                <SummarySheet data={data} page={page} />
              </div>
            ))}
          </div>
        )}
      </div>
    </PageContainer>
  );
}
