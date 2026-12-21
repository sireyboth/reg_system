import type { Metadata } from "next";
import { AttendanceSettingsView } from "@/features/attendance/settings-view";

export const metadata: Metadata = { title: "Attendance Settings" };

export default function AttendanceSettingsPage() {
  return <AttendanceSettingsView />;
}
