import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StudentFormView } from "@/features/students/student-form-view";

// The student id is only known at request time, and the app layout's AuthGuard reads the URL,
// so this route renders on request instead of being prerendered.
export const instant = false;

export const metadata: Metadata = { title: "Edit student" };

export default async function EditStudentPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) notFound();
  return <StudentFormView id={id} />;
}
