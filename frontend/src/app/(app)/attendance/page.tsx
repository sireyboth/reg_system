import type { Metadata } from "next";
import { AttendanceClassesView } from "@/features/attendance/classes-view";

export const metadata: Metadata = { title: "Attendance Management" };

export default function AttendancePage() {
  return <AttendanceClassesView />;
}
