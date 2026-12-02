import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintView } from "@/features/exams/print-view";

// Known only at request time (the id and the print options in the URL).
export const instant = false;

export const metadata: Metadata = { title: "Print" };

export default async function ExamPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) notFound();
  return <PrintView id={id} />;
}
