"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Download, FileSpreadsheet, Printer, RefreshCw } from "@/components/icons";
import { Button, Card, Dropdown, ErrorState, IconButton, Input, PageContainer, PageHeader, Skeleton, useToast, type DropdownItem, FilterPanel } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { ChoiceSelect } from "@/features/students/shared";
import { statisticsApi, type MonthlyStatistics, type StatisticsFilters } from "./api";
import { SegmentedTabs } from "@/features/exams/ui";
import { ByMonthTrend } from "./by-month-trend";
import { StatisticsCharts } from "./statistics-charts";
import { StatisticsTables } from "./statistics-tables";
import { SHEET_WIDTH, StatisticsSheet } from "./statistics-sheet";

type Tab = "tables" | "batch" | "month" | "sheet";

const thisMonth = () => new Date().toISOString().slice(0, 7);

function Filters({ data, filters, onChange }: { data?: MonthlyStatistics; filters: StatisticsFilters; onChange: (f: StatisticsFilters) => void }) {
  return (
    <>
      <ChoiceSelect
        id="ms-campus"
        label="Campus"
        emptyLabel="All campuses"
        value={filters.campus_id ?? ""}
        onChange={(v) => onChange({ ...filters, campus_id: v || undefined })}
        options={(data?.campuses ?? []).map((c) => ({ value: String(c.id), label: c.label }))}
      />
      <Input id="ms-month" type="month" label="Month" value={filters.month ?? thisMonth()} max={thisMonth()} onChange={(e) => onChange({ ...filters, month: e.target.value || undefined })} />
    </>
  );
}

const printHref = (f: StatisticsFilters) => `/monthly-report/statistics/print?${new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][])}`;

/** Print / save as PDF (the A4 sheet) and, with the Export permission, the Excel workbook for management. */
function ExportMenu({ filters }: { filters: StatisticsFilters }) {
  const { can } = useAuth();
  const toast = useToast();
  const excel = useAsyncAction(() => statisticsApi.export(filters), {
    onError: (err) => toast.error("Could not export the Excel file", { description: getErrorMessage(err) }),
  });

  const items: DropdownItem[] = [
    {
      id: "print",
      label: "Print / PDF",
      icon: Printer,
      description: "The one-page A4 sheet with the Registrar's Office stamp",
      onSelect: () => window.open(printHref(filters), "_blank", "noopener"),
    },
  ];
  if (can("monthly-report.export")) {
    items.push({
      id: "excel",
      label: "Excel (.xlsx)",
      icon: FileSpreadsheet,
      description: "Active & drop by batch, the comparison with the month before, and every table",
      onSelect: () => void excel.run(),
    });
  }

  return (
    <Dropdown
      align="end"
      trigger={(props) => (
        <Button leftIcon={Download} rightIcon={ChevronDown} loading={excel.pending} loadingText="Exporting…" {...props}>
          Export
        </Button>
      )}
      items={items}
    />
  );
}

/** The registrar's one-page monthly statistics, inside the app. */
export function StatisticsView() {
  const [filters, setFilters] = useState<StatisticsFilters>({});
  const [tab, setTab] = useState<Tab>("tables");
  const { data, loading, error, refetch } = useRequest((signal) => statisticsApi.get(filters, signal), filters);

  return (
    <PageContainer width="full">
      <PageHeader
        title="Monthly Statistics"
        titleInTabs
        description="Students by batch for one month, live from the main list."
        actions={<ExportMenu filters={filters} />}
      />
      <div className="flex flex-col gap-5">
        <Card>
          <FilterPanel active={Object.values(filters).filter(Boolean).length}>
            <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <Filters data={data} filters={filters} onChange={setFilters} />
              <div>
                <IconButton icon={RefreshCw} label="Refresh" variant="outline" onClick={refetch} disabled={loading} />
              </div>
            </div>
          </FilterPanel>
        </Card>
        {error && !data ? (
          <Card>
            <ErrorState error={error} onRetry={refetch} />
          </Card>
        ) : !data ? (
          <Skeleton className="h-[900px] rounded-xl" />
        ) : (
          <div className={cn("flex flex-col gap-5 transition-opacity", loading && "opacity-60")}>
            <SegmentedTabs<Tab>
              items={[
                { id: "tables", label: "Tables" },
                { id: "batch", label: "Charts" },
                { id: "month", label: "Month by month" },
                { id: "sheet", label: "Printed sheet" },
              ]}
              value={tab}
              onChange={setTab}
            />
            {tab === "tables" && <StatisticsTables data={data} />}
            {tab === "batch" && <StatisticsCharts data={data} />}
            {tab === "month" && <ByMonthTrend data={data.by_month} />}
            {tab === "sheet" && (
              // The sheet on a grey desk, as it prints.
              <div className="rounded-xl bg-[#d9d9d9] p-6">
                <FitWidth width={SHEET_WIDTH}>
                  <StatisticsSheet data={data} />
                </FitWidth>
              </div>
            )}
          </div>
        )}
      </div>
    </PageContainer>
  );
}

/** Print version: the sheet alone on a grey desk, with a small toolbar that is not printed. */
export function StatisticsPrintView() {
  const params = useSearchParams();
  const [filters, setFilters] = useState<StatisticsFilters>(() => ({ campus_id: params.get("campus_id") ?? undefined, month: params.get("month") ?? undefined }));
  const { data, error, refetch } = useRequest((signal) => statisticsApi.get(filters, signal), filters);

  // Fit the sheet on one A4 portrait page whatever the number of batches: just before printing, scale it
  // to the printable area (210 x 297 mm less 6 mm margins, at 96 px per inch).
  useEffect(() => {
    const PAGE = { width: (198 / 25.4) * 96, height: (285 / 25.4) * 96 };
    const sheet = () => document.querySelector<HTMLElement>(".statistics-sheet");
    const fit = () => {
      const el = sheet();
      if (!el) return;
      el.style.zoom = "";
      el.style.zoom = String(Math.min(1, PAGE.width / el.offsetWidth, PAGE.height / el.offsetHeight) * 0.93); // margin for the browser's own rounding
    };
    const reset = () => {
      const el = sheet();
      if (el) el.style.zoom = "";
    };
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
          <Filters data={data} filters={filters} onChange={setFilters} />
        </div>
        <Button size="sm" variant="secondary" leftIcon={Printer} onClick={() => window.print()} disabled={!data}>
          Print
        </Button>
        <Link href="/monthly-report/statistics" className="ml-auto text-sm text-white/80 underline hover:text-white">
          Back to the app
        </Link>
      </div>
      <div className="overflow-x-auto p-4 print:overflow-visible print:p-0">
        {error && !data ? <ErrorState error={error} onRetry={refetch} /> : data ? (
          <div className="mx-auto w-fit shadow-lg print:shadow-none">
            <StatisticsSheet data={data} />
          </div>
        ) : <Skeleton className="mx-auto h-[1400px] max-w-[1000px]" />}
      </div>
    </div>
  );
}

/** Shows the fixed-width sheet scaled down to the space available, like a page preview. */
export function FitWidth({ width, children }: { width: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setScale(Math.min(1, entry.contentRect.width / width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [width]);
  return (
    <div ref={box} className="w-full">
      <div className="mx-auto w-fit shadow-lg" style={{ zoom: scale }}>
        {children}
      </div>
    </div>
  );
}
