"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Printer } from "@/components/icons";
import { Button, ErrorState, Skeleton } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { monthlyLettersApi, type LettersFilters } from "./api";
import { COUNT_COLUMNS, CountsTable, MonthsTable, undatedNote } from "./letters-tables";
import { LettersFilterFields } from "./letters-view";

const CARDS = [{ label: "Documents", key: "taken" as const }, ...COUNT_COLUMNS.slice(1, 4)];

/** A4 portrait sheet of the Certificate Letters report, in paper colours. */
export function MonthlyLettersPrintView() {
  const params = useSearchParams();
  const [filters, setFilters] = useState<LettersFilters>(() => ({ campus_id: params.get("campus_id") ?? undefined, month: params.get("month") ?? undefined }));
  const { data, error, refetch } = useRequest((signal) => monthlyLettersApi.get(filters, signal), filters);

  return (
    <div className="min-h-dvh bg-[#e5e5e5] text-[#111] print:bg-white">
      <style>{`@media print { @page { size: A4 portrait; margin: 12mm; } :root, html, body { background: #fff !important; color-scheme: light !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } tr, .keep { break-inside: avoid; } }`}</style>
      <div className="sticky top-0 z-10 flex flex-wrap items-end gap-3 bg-[#111] px-4 py-2.5 text-white print:hidden [&_label]:text-white">
        <LettersFilterFields data={data} filters={filters} onChange={setFilters} />
        <Button size="sm" variant="secondary" leftIcon={Printer} onClick={() => window.print()} disabled={!data}>
          Print
        </Button>
        <Link href="/monthly-report/letters" className="ml-auto text-sm text-white/80 underline hover:text-white">
          Back to the app
        </Link>
      </div>
      <div className="overflow-x-auto p-4 print:overflow-visible print:p-0">
        {error ? (
          <ErrorState error={error} onRetry={refetch} />
        ) : !data ? (
          <Skeleton className="mx-auto h-[1100px] max-w-[794px]" />
        ) : (
          <article className="mx-auto w-full max-w-[794px] bg-white p-8 shadow-lg print:max-w-none print:p-0 print:shadow-none">
            <header className="text-center">
              <h1 className="text-lg font-bold uppercase tracking-wide">Certificate Letters</h1>
              <p className="text-sm">
                {data.month_name} · {data.campus?.label ?? "All campuses"}
              </p>
            </header>
            <dl className="keep mt-4 grid grid-cols-4 gap-2 text-center">
              {CARDS.map((c) => (
                <div key={c.key} className="border border-[#cfcfcf] py-2">
                  <dt className="text-xs text-[#555]">{c.label}</dt>
                  <dd className="text-2xl font-bold tabular-nums">{data.totals[c.key].toLocaleString("en-US")}</dd>
                </div>
              ))}
            </dl>
            {data.undated > 0 && <p className="mt-2 text-xs text-[#555]">{undatedNote(data.undated)}</p>}
            <h2 className="mt-5 text-sm font-bold uppercase">By letter type</h2>
            <CountsTable lead="Letter type" table={data.by_type} paper />
            <h2 className="mt-5 text-sm font-bold uppercase">By campus</h2>
            <CountsTable lead="Campus" table={data.by_campus} paper />
            <h2 className="mt-5 text-sm font-bold uppercase">By month</h2>
            <MonthsTable months={data.by_month} paper />
          </article>
        )}
      </div>
    </div>
  );
}
