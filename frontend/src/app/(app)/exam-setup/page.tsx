import type { Metadata } from "next";
import { ExamSetupView } from "@/features/exams/exam-setup-view";

export const metadata: Metadata = { title: "Exam Setup" };

export default function ExamSetupPage() {
  return <ExamSetupView />;
}
