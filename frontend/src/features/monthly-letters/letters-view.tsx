"use client";

import { useState } from "react";
import { CircleCheck, CircleX, FileSpreadsheet, FileText, Hourglass, Printer } from "@/components/icons";
import { Button, Card, ErrorState, FilterPanel, Input, PageContainer, PageHeader, Skeleton, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { StatCard } from "@/features/exams/ui";
import { ChoiceSelect } from "@/features/students/shared";
import { monthlyLettersApi, type LettersFilters, type MonthlyLetters } from "./api";
import { CountsTable, MonthsTable, undatedNote } from "./letters-tables";

export function LettersFilterFields({ data, filters, onChange }: { data?: MonthlyLetters; filters: LettersFilters; onChange: (f: LettersFilters) => void }) {
  return (
    <>
      <Input
        id="ml-month"
        type="month"
        label="Month"
        value={filters.month ?? data?.current_month ?? ""}
        max={data?.current_month}
        onChange={(e) => onChange({ ...filters, month: e.target.value || undefined })}
      />
      <ChoiceSelect
        id="ml-campus"
        label="Campus"
        emptyLabel="All campuses"
        value={filters.campus_id ?? ""}
        onChange={(v) => onChange({ ...filters, campus_id: v || undefined })}
        options={(data?.campuses ?? []).map((c) => ({ value: String(c.id), label: c.label }))}
      />
    </>
  );
}

const printHref = (f: LettersFilters) => `/monthly-report/letters/print?${new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][])}`;

/** Monthly Certificate Letters report, counted from the Outgoing Letters register. */
export function MonthlyLettersView() {
  const [filters, setFilters] = useState<LettersFilters>({});
  const { data, loading, error, refetch } = useRequest((signal) => monthlyLettersApi.get(filters, signal), filters);
  const { can } = useAuth();
  const toast = useToast();
  const excel = useAsyncAction(() => monthlyLettersApi.export(filters), {
    onError: (err) => toast.error("Could not export the Excel file", { description: getErrorMessage(err) }),
  });

  return (
    <PageContainer width="full">
      <PageHeader
        title="Certificate Letters"
        actions={
          <>
            {can("monthly-report.export") && (
              <Button variant="outline" leftIcon={FileSpreadsheet} loading={excel.pending} loadingText="Exporting…" onClick={() => void excel.run()}>
                Export Excel
              </Button>
            )}
            <Button leftIcon={Printer} onClick={() => window.open(printHref(filters), "_blank", "noopener")}>
              Print
            </Button>
          </>
        }
      />
      <div className="flex flex-col gap-5">
        <Card>
          <FilterPanel active={Object.values(filters).filter(Boolean).length}>
            <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <LettersFilterFields data={data} filters={filters} onChange={setFilters} />
            </div>
          </FilterPanel>
        </Card>
        {error ? (
          <Card>
            <ErrorState error={error} onRetry={refetch} />
          </Card>
        ) : !data ? (
          <>
            <Skeleton className="h-28 rounded-xl" />
            <Skeleton className="h-96 rounded-xl" />
          </>
        ) : (
          <div className={cn("flex flex-col gap-5 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard icon={FileText} tone="blue" label="Documents" value={data.totals.taken} />
              <StatCard icon={CircleCheck} tone="green" label="Done" value={data.totals.done} />
              <StatCard icon={Hourglass} tone="orange" label="In progress" value={data.totals.in_progress} />
              <StatCard icon={CircleX} tone="rose" label="Cancelled" value={data.totals.cancelled} />
            </div>
            {data.undated > 0 && <p className="text-[13px] text-fg-muted">{undatedNote(data.undated)}</p>}
            <Card title="By letter type" flush>
              <CountsTable lead="Letter type" table={data.by_type} />
            </Card>
            <Card title="By campus" flush>
              <CountsTable lead="Campus" table={data.by_campus} />
            </Card>
            <Card title="By month" flush>
              <MonthsTable months={data.by_month} />
            </Card>
          </div>
        )}
      </div>
    </PageContainer>
  );
}
