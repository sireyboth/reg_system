import type { Metadata } from "next";
import { ExamPeriodsView } from "@/features/exams/exam-periods-view";

export const metadata: Metadata = { title: "Exam Periods" };

export default function ExamPeriodsPage() {
  return <ExamPeriodsView />;
}
