import type { Metadata } from "next";
import { StudentMovesView } from "@/features/student-moves/student-moves-view";

export const metadata: Metadata = { title: "Move Students" };

export default function StudentMovesPage() {
  return <StudentMovesView />;
}
