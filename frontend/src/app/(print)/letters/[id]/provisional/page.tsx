import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProvisionalPrint } from "@/features/letters/provisional-print";

// Known only at request time (the letter id in the URL).
export const instant = false;

export const metadata: Metadata = { title: "Provisional Certificate" };

export default async function ProvisionalPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) notFound();
  return <ProvisionalPrint id={id} />;
}
