import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CertificateFormView } from "@/features/certificates/certificate-form-view";

// The id is only known at request time (same as the student edit page).
export const instant = false;

export const metadata: Metadata = { title: "Edit certificate details" };

export default async function EditCertificatePage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) notFound();
  return <CertificateFormView id={id} />;
}
