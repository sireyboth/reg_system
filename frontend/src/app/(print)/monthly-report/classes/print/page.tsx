import { Suspense } from "react";
import type { Metadata } from "next";
import { ClassPrintView } from "@/features/class-report/print-view";

export const metadata: Metadata = { title: "Students by Class (print)" };

export default function ClassPrintPage() {
  // The view reads the filters from the query string.
  return (
    <Suspense>
      <ClassPrintView />
    </Suspense>
  );
}
