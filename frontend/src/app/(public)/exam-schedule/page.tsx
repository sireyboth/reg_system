import { Suspense } from "react";
import type { Metadata } from "next";
import { ExamScheduleLookupView } from "@/features/exams/exam-schedule-lookup-view";

export const metadata: Metadata = { title: "Find my exam" };

export default function ExamSchedulePage() {
  // useSearchParams (?id=) needs a Suspense boundary for the static shell.
  return (
    <Suspense>
      <ExamScheduleLookupView />
    </Suspense>
  );
}
