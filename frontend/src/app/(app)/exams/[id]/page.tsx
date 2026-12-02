import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ExamPeriodView } from "@/features/exams/exam-period-view";

// The period id is only known at request time, and the app layout's AuthGuard reads the URL,
// so this route renders on request instead of being prerendered.
export const instant = false;

export const metadata: Metadata = { title: "Exam Period" };

export default async function ExamPeriodPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) notFound();
  return <ExamPeriodView id={id} />;
}
