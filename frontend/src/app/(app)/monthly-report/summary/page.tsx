import type { Metadata } from "next";
import { StudentReportView } from "@/features/student-report/student-report-view";

export const metadata: Metadata = { title: "Student Report" };

export default function StudentReportPage() {
  return <StudentReportView />;
}
