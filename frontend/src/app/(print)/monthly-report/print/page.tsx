import { Suspense } from "react";
import type { Metadata } from "next";
import { ReportPrintView } from "@/features/monthly-report/report-print-view";

export const metadata: Metadata = { title: "Monthly Enrollment Report" };

export default function MonthlyReportPrintPage() {
  // The view reads the month and campus from the query string.
  return (
    <Suspense>
      <ReportPrintView />
    </Suspense>
  );
}
