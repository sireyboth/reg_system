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
import { PARTS, SegmentationSheet, type Part } from "./sheet";

/** Segmentation Report: pick the batch and campus, then print or export. */
export function SegmentationView() {
  const { can } = useAuth();
  const toast = useToast();
  const [filters, setFilters] = useState<SegmentationFilters>({});
  // Only changes what is drawn, so it is not sent with the request.
  const [part, setPart] = useState<Part>("all");
  const { data, loading, error, refetch } = useRequest((signal) => segmentationApi.get(filters, signal), filters);
  const excel = useAsyncAction(() => segmentationApi.export(filters), {
    onError: (err) => toast.error("Could not export the Excel file", { description: getErrorMessage(err) }),
  });
  // One list holds both choices about campuses: "total" is the All campuses sheet alone.
  const setCampus = (value: string) =>
    setFilters((f) => ({ ...f, campus_id: value && value !== "total" ? value : undefined, total_only: value === "total" ? "1" : undefined }));
  const batches = data?.batches ?? [];
  const chosen = data?.batch_ids ?? [];
  const everyBatch = filters.batches === "all" || (batches.length > 0 && chosen.length === batches.length);
  const setBatches = (value: string) => setFilters((f) => ({ ...f, batches: value || undefined }));
  // Unticking the last batch goes back to the newest one.
  const toggle = (id: number) => setBatches((chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id]).join(","));
  const query = new URLSearchParams(Object.entries({ ...filters, part: part === "all" ? undefined : part }).filter((e): e is [string, string] => Boolean(e[1]))).toString();

  return (
    <PageContainer width="full">
      <PageHeader
        title="Segmentation"
        titleInTabs
        description="Province, grade 12 results, scholarship and high school, for the batches you choose."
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
          <div className="flex flex-col gap-4">
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Batches</legend>
              <div className="flex flex-wrap gap-1.5">
                <BatchChip on={everyBatch} onClick={() => setBatches(everyBatch ? "" : "all")}>
                  All batches
                </BatchChip>
                {batches.map((b) => (
                  <BatchChip key={b.id} on={chosen.includes(b.id)} onClick={() => toggle(b.id)}>
                    {b.label}
                  </BatchChip>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Show and print</legend>
              <div className="flex flex-wrap gap-1.5">
                {PARTS.map((p) => (
                  <BatchChip key={p.id} on={part === p.id} onClick={() => setPart(p.id)}>
                    {p.label}
                  </BatchChip>
                ))}
              </div>
            </fieldset>
            <div className="sm:max-w-xs">
              <ChoiceSelect
                id="sg-campus"
                label="Campus"
                emptyLabel="Each campus, then all campuses"
                value={filters.total_only ? "total" : (filters.campus_id ?? "")}
                onChange={setCampus}
                options={[{ value: "total", label: "All campuses together only" }, ...(data?.campuses ?? []).map((c) => ({ value: String(c.id), label: c.label }))]}
              />
            </div>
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
            <EmptyState title="No students to report" description="No student of these batches is registered at this campus." />
          </Card>
        ) : (
          <div className={cn("flex flex-col gap-5 transition-opacity", loading && "opacity-60")}>
            {data.sheets.map((page) => (
              <div key={page.campus_label} className="overflow-x-auto rounded-xl border border-border bg-white shadow-xs">
                <div className="w-full">
                  <SegmentationSheet data={data} page={page} part={part} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </PageContainer>
  );
}

function BatchChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn("h-9 rounded-lg border px-3 text-sm font-semibold transition-colors", on ? "border-primary bg-primary text-primary-fg" : "border-border text-fg-muted hover:bg-surface-hover hover:text-fg")}
    >
      {children}
    </button>
  );
}
