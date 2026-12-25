import type { Metadata } from "next";
import { StudentLoginForm } from "@/features/auth/student-login-form";

export const metadata: Metadata = { title: "Student sign in" };

export default function StudentLoginPage() {
  return <StudentLoginForm />;
}
