import { StudentFrameTransition, StudentShell } from "@/components/student";

/** Redesigned pages for students and parents. No auth guard: each page asks for what it needs. */
export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return (
    <StudentFrameTransition>
      <StudentShell>{children}</StudentShell>
    </StudentFrameTransition>
  );
}
