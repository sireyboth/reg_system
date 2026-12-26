"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { FileSpreadsheet, Printer } from "@/components/icons";
import { Button, Card, EmptyState, ErrorState, PageContainer, PageHeader, Skeleton, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { FitWidth } from "@/features/monthly-statistics/statistics-view";
import { ChoiceSelect } from "@/features/students/shared";
import { studentReportApi, type StudentReport } from "./api";
import { REPORT_WIDTH, ReportSheet } from "./report-sheet";

function useStudentReport(initialMonth?: string) {
  const [month, setMonth] = useState(initialMonth);
  const request = useRequest((signal) => studentReportApi.get(month, signal), { month });
  return { ...request, month, setMonth };
}

function MonthSelect({ data, month, onChange }: { data?: StudentReport; month?: string; onChange: (m: string | undefined) => void }) {
  return (
    <ChoiceSelect
      id="sr-month"
      label="Month"
      emptyLabel="Latest saved month"
      value={month ?? ""}
      onChange={(v) => onChange(v || undefined)}
      options={(data?.months ?? []).map((m) => ({ value: m.month, label: m.label }))}
    />
  );
}

export function StudentReportView() {
  const { can } = useAuth();
  const toast = useToast();
  const { data, loading, error, refetch, month, setMonth } = useStudentReport();
  const excel = useAsyncAction(() => studentReportApi.export(month), {
    onError: (err) => toast.error("Could not export the Excel file", { description: getErrorMessage(err) }),
  });
  const ready = Boolean(data?.month);

  return (
    <PageContainer width="full">
      <PageHeader
        title="Student Report"
        description="Summary by campus and batch: a saved month compared with the month before."
        actions={
          <div className="flex gap-2">
            {can("monthly-report.export") && (
              <Button variant="outline" leftIcon={FileSpreadsheet} disabled={!ready} loading={excel.pending} loadingText="Exporting…" onClick={() => void excel.run()}>
                Excel
              </Button>
            )}
            <Button leftIcon={Printer} disabled={!ready} onClick={() => window.open(`/monthly-report/summary/print${month ? `?month=${month}` : ""}`, "_blank", "noopener")}>
              Print / PDF
            </Button>
          </div>
        }
      />
      <div className="flex flex-col gap-5">
        <Card>
          <div className="max-w-60">
            <MonthSelect data={data} month={month} onChange={setMonth} />
          </div>
        </Card>
        {error && !data ? (
          <Card>
            <ErrorState error={error} onRetry={refetch} />
          </Card>
        ) : !data ? (
          <Skeleton className="h-[900px] rounded-xl" />
        ) : !data.month ? (
          <Card>
            <EmptyState title="No month saved yet" description="Save this month on the Monthly Report page, then the report appears here." action={<Link href="/monthly-report" className="underline">Open Monthly Report</Link>} />
          </Card>
        ) : (
          // The sheet on a grey desk, as it prints.
          <div className={cn("rounded-xl bg-[#d9d9d9] p-3 transition-opacity sm:p-6", loading && "opacity-60")}>
            <FitWidth width={REPORT_WIDTH}>
              <ReportSheet data={data} />
            </FitWidth>
          </div>
        )}
      </div>
    </PageContainer>
  );
}

/** Print version: the sheet alone, each block kept whole on one A4 portrait page. */
export function StudentReportPrintView() {
  const params = useSearchParams();
  const { data, error, refetch, month, setMonth } = useStudentReport(params.get("month") ?? undefined);

  // Scale the sheet to the printable width (210 mm less 6 mm margins, at 96 px per inch). It runs over
  // several pages when there are many campuses; the tables themselves are not split.
  useEffect(() => {
    const width = (198 / 25.4) * 96;
    const zoom = (value: string) => {
      const el = document.querySelector<HTMLElement>(".student-report-sheet");
      if (el) el.style.zoom = value;
    };
    const fit = () => zoom(String(width / REPORT_WIDTH));
    const reset = () => zoom("");
    window.addEventListener("beforeprint", fit);
    window.addEventListener("afterprint", reset);
    return () => {
      window.removeEventListener("beforeprint", fit);
      window.removeEventListener("afterprint", reset);
    };
  }, []);

  return (
    <div className="min-h-dvh bg-[#e5e5e5] text-[#111] print:bg-white">
      <style>{`@media print { @page { size: A4 portrait; margin: 6mm; } :root, html, body { background: #fff !important; color-scheme: light !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } .keep { break-inside: avoid; } }`}</style>
      <div className="sticky top-0 z-10 flex flex-wrap items-end gap-3 bg-[#111] px-4 py-2.5 text-white print:hidden [&_label]:text-white">
        <div className="w-56">
          <MonthSelect data={data} month={month} onChange={setMonth} />
        </div>
        <Button size="sm" variant="secondary" leftIcon={Printer} onClick={() => window.print()} disabled={!data?.month}>
          Print
        </Button>
        <Link href="/monthly-report/summary" className="ml-auto text-sm text-white/80 underline hover:text-white">
          Back to the app
        </Link>
      </div>
      <div className="overflow-x-auto p-4 print:overflow-visible print:p-0">
        {error && !data ? (
          <ErrorState error={error} onRetry={refetch} />
        ) : !data ? (
          <Skeleton className="mx-auto h-[1400px] max-w-[1100px]" />
        ) : data.month ? (
          <div className="mx-auto w-fit shadow-lg print:shadow-none">
            <ReportSheet data={data} />
          </div>
        ) : (
          <p className="text-center">No month is saved yet.</p>
        )}
      </div>
    </div>
  );
}
