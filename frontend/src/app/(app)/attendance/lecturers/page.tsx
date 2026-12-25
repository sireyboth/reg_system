import type { Metadata } from "next";
import { LecturersView } from "@/features/attendance/lecturers-view";

export const metadata: Metadata = { title: "Attendance Lecturers" };

export default function AttendanceLecturersPage() {
  return <LecturersView />;
}
