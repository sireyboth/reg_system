import type { Metadata } from "next";
import { ScheduleView } from "@/features/attendance/schedule-view";

export const metadata: Metadata = { title: "Attendance Schedule" };

export default function AttendanceSchedulePage() {
  return <ScheduleView />;
}
