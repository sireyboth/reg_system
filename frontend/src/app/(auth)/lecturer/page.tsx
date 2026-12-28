import type { Metadata } from "next";
import { LecturerLoginForm } from "@/features/auth/lecturer-login-form";

export const metadata: Metadata = { title: "STUDENT ROSTER - Lecturer sign in" };

export default function LecturerLoginPage() {
  return <LecturerLoginForm />;
}
