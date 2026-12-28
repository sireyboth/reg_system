import type { Metadata } from "next";
import { StudentReportView } from "@/features/student-report/dashboard-view";

export const metadata: Metadata = { title: "Student Report" };

export default function StudentReportPage() {
  return <StudentReportView />;
}
