"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Printer } from "@/components/icons";
import { Button, ErrorState, Skeleton } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { ChoiceSelect } from "@/features/students/shared";
import { studentReportApi, type StudentReport } from "./api";
import { REPORT_WIDTH, ReportSheet } from "./report-sheet";

export function useStudentReport(initialMonth?: string) {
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
