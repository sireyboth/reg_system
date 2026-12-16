import type { Metadata } from "next";
import { StudentProblemsView } from "@/features/student-problems/student-problems-view";

export const metadata: Metadata = { title: "Student's Problem" };

export default function StudentProblemsPage() {
  return <StudentProblemsView />;
}
