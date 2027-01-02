import type { Metadata } from "next";
import { ManagementSummaryView } from "@/features/management-summary/management-summary-view";

export const metadata: Metadata = { title: "Management Summary" };

export default function ManagementSummaryPage() {
  return <ManagementSummaryView />;
}
