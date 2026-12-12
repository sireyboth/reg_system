import type { Metadata } from "next";
import { MonthlyReportView } from "@/features/monthly-report/monthly-report-view";

export const metadata: Metadata = { title: "Monthly Report" };

export default function MonthlyReportPage() {
  return <MonthlyReportView />;
}
