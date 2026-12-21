import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ContractPrintView } from "@/features/digital-docs/contract-print-view";

// Known only at request time (the contract id in the URL).
export const instant = false;

export const metadata: Metadata = { title: "Print contract" };

export default async function ContractPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) notFound();
  return <ContractPrintView id={id} />;
}
