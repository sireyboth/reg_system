import type { Metadata } from "next";
import { StudentPage } from "@/components/student";
import { StudentHomeView } from "@/features/student-home/student-home-view";

export const metadata: Metadata = { title: "ការិយាល័យសិក្សា · Registrar Office", robots: { index: false, follow: false } };

/** Where students start: their next date and the office's services. */
export default function StudentHomePage() {
  return (
    <StudentPage>
      <StudentHomeView />
    </StudentPage>
  );
}
