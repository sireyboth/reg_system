import type { Metadata } from "next";
import { ReportCardsView } from "@/features/attendance/report-cards-view";

export const metadata: Metadata = { title: "Report Cards" };

export default function ReportCardsPage() {
  return <ReportCardsView />;
}
