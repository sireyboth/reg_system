import { Suspense } from "react";
import type { Metadata } from "next";
import { FacultyPrintView } from "@/features/faculty-report/print-view";

export const metadata: Metadata = { title: "Students by Faculty and Major" };

export default function FacultyPrintPage() {
  // The view reads the filters from the query string.
  return (
    <Suspense>
      <FacultyPrintView />
    </Suspense>
  );
}
