import { Suspense } from "react";
import type { Metadata } from "next";
import { StudentReportPrintView } from "@/features/student-report/student-report-view";

export const metadata: Metadata = { title: "Student Report" };

export default function StudentReportPrintPage() {
  // The view reads the month from the query string.
  return (
    <Suspense>
      <StudentReportPrintView />
    </Suspense>
  );
}
