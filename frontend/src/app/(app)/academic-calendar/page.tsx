import type { Metadata } from "next";
import { CalendarView } from "@/features/calendar/calendar-view";

export const metadata: Metadata = { title: "Academic Calendar" };

export default function AcademicCalendarPage() {
  return <CalendarView />;
}
