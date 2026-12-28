import type { Metadata, Viewport } from "next";
import { StudentReportView } from "@/features/attendance/student-report-view";

export const metadata: Metadata = { title: "របាយការណ៍សិក្សា · My report card", robots: { index: false, follow: false } };

export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1 };

/** The student's own scores and attendance, on the phone they check in with. */
export default function StudentReportPage() {
  return <StudentReportView />;
}
