"use client";

import { useSearchParams } from "next/navigation";
import { ArrowLeft, Printer } from "@/components/icons";
import { Button, ButtonLink, ErrorState, Skeleton } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { segmentationApi } from "./api";
import { PARTS, SegmentationSheet, SEGMENTATION_WIDTH } from "./sheet";

/** The report alone on A4 portrait; each campus starts a new page and long lists run on. */
export function SegmentationPrintView() {
  const params = useSearchParams();
  const filters = { batches: params.get("batches") ?? undefined, campus_id: params.get("campus_id") ?? undefined, total_only: params.get("total_only") ?? undefined };
  const part = PARTS.find((p) => p.id === params.get("part"))?.id;
  const { data, error, refetch } = useRequest((signal) => segmentationApi.get(filters, signal), filters);

  return (
    <div className="min-h-dvh overflow-x-auto bg-[#e5e5e5] print:overflow-visible print:bg-white">
      <style>{`.sheet-page { margin: 0 auto; width: ${SEGMENTATION_WIDTH}px; } .sheet-page tr { break-inside: avoid; } .sheet-page h3 { break-after: avoid; } .sheet-page .keep { break-inside: avoid; } .sheet-page + .sheet-page { margin-top: 16px; } @media print { .sheet-page + .sheet-page { margin-top: 0; break-before: page; } @page { size: A4 portrait; margin: 8mm 0; } :root, html, body { background: #fff !important; color-scheme: light !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
      <div className="sticky left-0 top-0 z-10 flex gap-3 bg-[#1e4fa3] px-4 py-2.5 print:hidden">
        <ButtonLink href="/monthly-report/segmentation" variant="outline" leftIcon={ArrowLeft}>
          Back
        </ButtonLink>
        <Button variant="outline" leftIcon={Printer} disabled={!data?.sheets.length} onClick={() => window.print()}>
          Print / Save PDF
        </Button>
      </div>
      <div className="py-4 print:py-0">
        {error && !data ? (
          <ErrorState error={error} onRetry={refetch} />
        ) : !data ? (
          <Skeleton className="mx-auto h-[600px] w-[794px]" />
        ) : !data.sheets.length ? (
          <p className="text-center text-[#111]">No students to report.</p>
        ) : (
          data.sheets.map((page) => (
            <div key={page.campus_label} className="sheet-page">
              <SegmentationSheet data={data} page={page} part={part} />
            </div>
          ))
        )}
      </div>
    </div>
  );
}
