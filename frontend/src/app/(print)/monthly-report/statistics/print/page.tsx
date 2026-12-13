import { Suspense } from "react";
import type { Metadata } from "next";
import { StatisticsPrintView } from "@/features/monthly-statistics/statistics-view";

export const metadata: Metadata = { title: "Monthly Students Statistics" };

export default function MonthlyStatisticsPrintPage() {
  // The view reads the campus and month from the query string.
  return (
    <Suspense>
      <StatisticsPrintView />
    </Suspense>
  );
}
