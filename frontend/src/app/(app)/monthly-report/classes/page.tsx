import type { Metadata } from "next";
import { StudentsByClassView } from "@/features/class-report/students-by-class-view";

export const metadata: Metadata = { title: "Students by Class" };

export default function StudentsByClassPage() {
  return <StudentsByClassView />;
}
