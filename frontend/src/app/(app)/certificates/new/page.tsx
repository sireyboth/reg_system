import type { Metadata } from "next";
import { CertificateFormView } from "@/features/certificates/certificate-form-view";

export const metadata: Metadata = { title: "Add certificate details" };

export default function NewCertificatePage() {
  return <CertificateFormView />;
}
