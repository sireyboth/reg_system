"use client";

import { useState } from "react";
import { FileSpreadsheet, Printer } from "@/components/icons";
import { Button, ButtonLink, Card, EmptyState, ErrorState, PageContainer, PageHeader, Skeleton, useToast } from "@/components/ui";
import { ChoiceSelect } from "@/features/students/shared";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { segmentationApi, type SegmentationFilters } from "./api";
import { SegmentationSheet } from "./sheet";

/** Segmentation Report: pick the batch and campus, then print or export. */
export function SegmentationView() {
  const { can } = useAuth();
  const toast = useToast();
  const [filters, setFilters] = useState<SegmentationFilters>({});
  const { data, loading, error, refetch } = useRequest((signal) => segmentationApi.get(filters, signal), filters);
  const excel = useAsyncAction(() => segmentationApi.export(filters), {
    onError: (err) => toast.error("Could not export the Excel file", { description: getErrorMessage(err) }),
  });
  const set = (key: keyof SegmentationFilters) => (value: string) => setFilters((f) => ({ ...f, [key]: value || undefined }));
  const query = new URLSearchParams(Object.entries(filters).filter((e): e is [string, string] => Boolean(e[1]))).toString();

  return (
    <PageContainer width="full">
      <PageHeader
        title="Segmentation"
        titleInTabs
        description="Where a batch comes from: province of birth and high school, campus by campus."
        actions={
          data?.sheets.length ? (
            <>
              {can("monthly-report.export") && (
                <Button variant="outline" leftIcon={FileSpreadsheet} loading={excel.pending} loadingText="Exporting…" onClick={() => void excel.run()}>
                  Excel
                </Button>
              )}
              <ButtonLink href={`/monthly-report/segmentation/print${query ? `?${query}` : ""}`} leftIcon={Printer}>
                Print / PDF
              </ButtonLink>
            </>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-5">
        <Card>
          <div className="grid grid-cols-2 gap-3 sm:max-w-md">
            <ChoiceSelect id="sg-batch" label="Batch" emptyLabel="Newest batch" value={filters.batch_id ?? ""} onChange={set("batch_id")} options={(data?.batches ?? []).map((b) => ({ value: String(b.id), label: b.label }))} />
            <ChoiceSelect id="sg-campus" label="Campus" emptyLabel="All campuses" value={filters.campus_id ?? ""} onChange={set("campus_id")} options={(data?.campuses ?? []).map((c) => ({ value: String(c.id), label: c.label }))} />
          </div>
        </Card>

        {error && !data ? (
          <Card>
            <ErrorState error={error} onRetry={refetch} />
          </Card>
        ) : !data ? (
          <Skeleton className="h-[600px] rounded-xl" />
        ) : !data.sheets.length ? (
          <Card>
            <EmptyState title="No students to report" description="No student is registered in this batch at this campus." />
          </Card>
        ) : (
          <div className={cn("flex flex-col gap-5 transition-opacity", loading && "opacity-60")}>
            {data.sheets.map((page) => (
              <div key={page.campus_label} className="overflow-x-auto rounded-xl border border-border bg-white shadow-xs">
                <div className="mx-auto w-fit">
                  <SegmentationSheet data={data} page={page} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </PageContainer>
  );
}
