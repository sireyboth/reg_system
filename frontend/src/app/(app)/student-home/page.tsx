import type { Metadata } from "next";
import { StudentHomeAdminView } from "@/features/student-home/student-home-admin-view";

export const metadata: Metadata = { title: "Student Home Page" };

export default function StudentHomeAdminPage() {
  return <StudentHomeAdminView />;
}
