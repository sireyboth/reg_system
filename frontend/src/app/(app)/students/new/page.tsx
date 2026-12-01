import type { Metadata } from "next";
import { StudentFormView } from "@/features/students/student-form-view";

export const metadata: Metadata = { title: "Add student" };

export default function NewStudentPage() {
  return <StudentFormView />;
}
