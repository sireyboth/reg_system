"use client";

import { useSearchParams } from "next/navigation";
import { ArrowLeft, Printer } from "@/components/icons";
import { Button, ButtonLink, ErrorState, Skeleton } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { dailyApi } from "./api";
import { BoardSheet, BOARD_WIDTH } from "./board-sheet";
import { DailySheet, DAILY_WIDTH, scopeLabel } from "./daily-sheet";

/** The sheet alone on A4 landscape (its 1040px is just under the printable width). */
function PrintPage({ back, ready, width, children }: { back: string; ready: boolean; width: number; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh overflow-x-auto bg-[#e5e5e5] print:overflow-visible print:bg-white">
      <style>{`.sheet-page { margin: 0 auto; width: ${width}px; } .sheet-page tr, .sheet-page .keep { break-inside: avoid; } .sheet-page h3 { break-after: avoid; } @media print { @page { size: A4 landscape; margin: 6mm 0; } :root, html, body { background: #fff !important; color-scheme: light !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
      <div className="sticky left-0 top-0 z-10 flex gap-3 bg-[#1e4fa3] px-4 py-2.5 print:hidden">
        <ButtonLink href={back} variant="outline" leftIcon={ArrowLeft}>
          Back
        </ButtonLink>
        <Button variant="outline" leftIcon={Printer} disabled={!ready} onClick={() => window.print()}>
          Print / Save PDF
        </Button>
      </div>
      <div className="py-4 print:py-0">
        <div className="sheet-page">{children}</div>
      </div>
    </div>
  );
}

export function BoardPrintView() {
  const params = useSearchParams();
  const filters = { batch_id: params.get("batch_id") ?? undefined, date: params.get("date") ?? undefined };
  const { data, error, refetch } = useRequest((signal) => dailyApi.board(filters, signal), filters);

  return (
    <PrintPage back="/monthly-report/year-one" ready={Boolean(data)} width={BOARD_WIDTH}>
      {error && !data ? <ErrorState error={error} onRetry={refetch} /> : !data ? <Skeleton className="h-[600px]" /> : <BoardSheet board={data} />}
    </PrintPage>
  );
}

export function DailyPrintView() {
  const params = useSearchParams();
  const filters = { month: params.get("month") ?? undefined, batch_id: params.get("batch_id") ?? undefined, campus_id: params.get("campus_id") ?? undefined };
  const { data, error, refetch } = useRequest((signal) => dailyApi.daily(filters, signal), filters);

  return (
    <PrintPage back="/monthly-report/daily" ready={Boolean(data)} width={DAILY_WIDTH}>
      {error && !data ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : !data ? (
        <Skeleton className="h-[600px]" />
      ) : (
        <DailySheet data={data} scope={scopeLabel(data, filters.batch_id, filters.campus_id)} />
      )}
    </PrintPage>
  );
}
