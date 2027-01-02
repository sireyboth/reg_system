import { Suspense } from "react";
import type { Metadata } from "next";
import { SummaryPrintView } from "@/features/management-summary/print-view";

export const metadata: Metadata = { title: "Monthly Summary Report" };

export default function ManagementSummaryPrintPage() {
  // The view reads the filters from the query string.
  return (
    <Suspense>
      <SummaryPrintView />
    </Suspense>
  );
}
