import { Noto_Sans, Noto_Sans_Khmer } from "next/font/google";
import { StudentFrameTransition, StudentShell } from "@/components/student";

/** The formal typeface of the student pages: easy to read in Khmer, for students and their parents. */
const notoKhmer = Noto_Sans_Khmer({ subsets: ["khmer"], variable: "--font-noto-khmer", display: "swap", adjustFontFallback: false });
const noto = Noto_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-noto", display: "swap" });

/** Redesigned pages for students and parents. No auth guard: each page asks for what it needs. */
export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return (
    <StudentFrameTransition>
      <div className={`${noto.variable} ${notoKhmer.variable}`}>
        <StudentShell>{children}</StudentShell>
      </div>
    </StudentFrameTransition>
  );
}
