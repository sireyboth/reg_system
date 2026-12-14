import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ExamScheduleLookupView } from "@/features/exams/exam-schedule-lookup-view";

// One exam period's own student link. The code is only known at request time.
export const instant = false;

export const metadata: Metadata = { title: "Find my exam" };

export default async function ExamPeriodSchedulePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9]{1,16}$/.test(code)) notFound();
  return (
    <Suspense>
      <ExamScheduleLookupView periodCode={code} />
    </Suspense>
  );
}
