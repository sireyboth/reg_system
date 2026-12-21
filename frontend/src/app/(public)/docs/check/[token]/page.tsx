import type { Metadata } from "next";
import { RequestCheckView } from "@/features/digital-docs/request-check-view";

// The token is only known at request time, so this route renders on request instead of being prerendered.
export const instant = false;

export const metadata: Metadata = { title: "ពិនិត្យពាក្យស្នើសុំ · Check request", robots: { index: false, follow: false } };

/** What a request's QR code opens: whether the request is genuine, and its status. */
export default async function RequestCheckPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <RequestCheckView token={token} />;
}
