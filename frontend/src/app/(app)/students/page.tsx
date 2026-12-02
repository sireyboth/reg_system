import { Suspense } from "react";
import type { Metadata } from "next";
import { StudentsView } from "@/features/students/students-view";

export const metadata: Metadata = { title: "Students" };

export default function StudentsPage() {
  // StudentsView reads its starting filters from the query string (links from the dashboard).
  return (
    <Suspense>
      <StudentsView />
    </Suspense>
  );
}
