import { Suspense } from "react";
import type { Metadata } from "next";
import { StudentPage } from "@/components/student";
import { StudentReportView } from "@/features/attendance/student-report-view";

export const metadata: Metadata = { title: "របាយការណ៍វត្តមាន · Attendance report", robots: { index: false, follow: false } };

/** The student's own scores and attendance, on the phone they check in with. */
export default function StudentReportPage() {
  // useSearchParams (?subject=) needs a Suspense boundary for the static shell.
  return (
    <StudentPage>
      <Suspense>
        <StudentReportView />
      </Suspense>
    </StudentPage>
  );
}
