import type { Metadata } from "next";
import { SetupView } from "@/features/students/setup-view";

export const metadata: Metadata = { title: "Academic Setup" };

export default function AcademicSetupPage() {
  return <SetupView />;
}
