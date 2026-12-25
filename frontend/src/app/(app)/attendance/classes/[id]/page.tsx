import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AttendanceClassView } from "@/features/attendance/class-view";

// The class id is only known at request time, and the app layout's AuthGuard reads the URL,
// so this route renders on request instead of being prerendered.
export const instant = false;

export const metadata: Metadata = { title: "Attendance Class" };

export default async function AttendanceClassPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; add?: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) notFound();
  const { tab, add } = await searchParams;
  return <AttendanceClassView id={id} initialTab={tab === "grades" ? "grades" : "attendance"} initialPicking={add === "1"} />;
}
