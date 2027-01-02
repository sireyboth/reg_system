import type { Metadata } from "next";
import { FacultyReportView } from "@/features/faculty-report/faculty-report-view";

export const metadata: Metadata = { title: "Faculty Report" };

export default function FacultyReportPage() {
  return <FacultyReportView />;
}
