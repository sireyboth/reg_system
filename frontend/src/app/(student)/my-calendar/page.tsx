import { Suspense } from "react";
import type { Metadata } from "next";
import { StudentPage } from "@/components/student";
import { StudentCalendarView } from "@/features/calendar/student-calendar-view";

export const metadata: Metadata = { title: "ប្រតិទិនសិក្សា · Academic calendar", robots: { index: false, follow: false } };

export default function MyCalendarPage() {
  // useSearchParams (?id=) needs a Suspense boundary for the static shell.
  return (
    <StudentPage>
      <Suspense>
        <StudentCalendarView />
      </Suspense>
    </StudentPage>
  );
}
