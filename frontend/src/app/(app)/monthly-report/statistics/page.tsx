import type { Metadata } from "next";
import { StatisticsView } from "@/features/monthly-statistics/statistics-view";

export const metadata: Metadata = { title: "Monthly Statistics" };

export default function MonthlyStatisticsPage() {
  return <StatisticsView />;
}
