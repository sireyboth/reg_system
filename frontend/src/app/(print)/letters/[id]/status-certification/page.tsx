import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StatusCertificationPrint } from "@/features/letters/status-certification-print";

// Known only at request time (the letter id in the URL).
export const instant = false;

export const metadata: Metadata = { title: "Student Status Certification" };

export default async function StatusCertificationPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) notFound();
  return <StatusCertificationPrint id={id} />;
}
