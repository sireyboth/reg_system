import { Suspense } from "react";
import type { Metadata } from "next";
import { DailyPrintView } from "@/features/daily-statistics/print-views";

export const metadata: Metadata = { title: "Daily Student Statistics" };

export default function Page() {
  // The view reads the filters from the query string.
  return (
    <Suspense>
      <DailyPrintView />
    </Suspense>
  );
}
