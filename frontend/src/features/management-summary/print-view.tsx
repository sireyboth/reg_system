"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Printer } from "@/components/icons";
import { Button, ButtonLink, ErrorState, Skeleton } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { summaryApi } from "./api";
import { SummarySheet, SUMMARY_WIDTH } from "./sheet";

/** The summary alone, each campus shrunk to its own A4 landscape page. */
export function SummaryPrintView() {
  const params = useSearchParams();
  const filters = { month: params.get("month") ?? undefined, campus_id: params.get("campus_id") ?? undefined };
  const { data, error, refetch } = useRequest((signal) => summaryApi.get(filters, signal), filters);

  useEffect(() => {
    const pages = () => document.querySelectorAll<HTMLElement>(".sheet-page");
    const px = (mm: number) => (mm / 25.4) * 96;
    // A4 landscape less 8 mm margins.
    const fit = () => pages().forEach((el) => (el.style.zoom = String(Math.min(1, px(281) / el.scrollWidth, (px(194) - 8) / el.scrollHeight))));
    const reset = () => pages().forEach((el) => (el.style.zoom = ""));
    window.addEventListener("beforeprint", fit);
    window.addEventListener("afterprint", reset);
    return () => {
      window.removeEventListener("beforeprint", fit);
      window.removeEventListener("afterprint", reset);
    };
  }, []);

  return (
    <div className="min-h-dvh overflow-x-auto bg-[#e5e5e5] print:overflow-visible print:bg-white">
      <style>{`.sheet-page { margin: 0 auto; width: ${SUMMARY_WIDTH}px; } .keep, .sheet-page tr { break-inside: avoid; } .sheet-page + .sheet-page { margin-top: 16px; } @media print { .sheet-page + .sheet-page { margin-top: 0; break-before: page; } @page { size: A4 landscape; margin: 8mm; } :root, html, body { background: #fff !important; color-scheme: light !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
      <div className="sticky left-0 top-0 z-10 flex gap-3 bg-[#1e4fa3] px-4 py-2.5 print:hidden">
        <ButtonLink href="/monthly-report/management" variant="outline" leftIcon={ArrowLeft}>
          Back
        </ButtonLink>
        <Button variant="outline" leftIcon={Printer} disabled={!data?.month} onClick={() => window.print()}>
          Print / Save PDF
        </Button>
      </div>
      <div className="py-4 print:py-0">
        {error && !data ? (
          <ErrorState error={error} onRetry={refetch} />
        ) : !data ? (
          <Skeleton className="mx-auto h-[600px] w-[1060px]" />
        ) : !data.month ? (
          <p className="text-center text-[#111]">No month is saved yet.</p>
        ) : (
          data.sheets.map((page) => (
            <div key={page.campus_label} className="sheet-page">
              <SummarySheet data={data} page={page} />
            </div>
          ))
        )}
      </div>
    </div>
  );
}
