import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TranscriptPrint } from "@/features/letters/transcript-print";

// Known only at request time (the letter id in the URL).
export const instant = false;

export const metadata: Metadata = { title: "Official Transcript" };

export default async function TranscriptPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) notFound();
  return <TranscriptPrint id={id} />;
}
