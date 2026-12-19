import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AttendanceClassView } from "@/features/attendance/class-view";

// The class id is only known at request time, and the app layout's AuthGuard reads the URL,
// so this route renders on request instead of being prerendered.
export const instant = false;

export const metadata: Metadata = { title: "Class Attendance" };

export default async function AttendanceClassPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) notFound();
  return <AttendanceClassView id={id} />;
}
