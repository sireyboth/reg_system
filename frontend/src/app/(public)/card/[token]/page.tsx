import type { Metadata } from "next";
import { CardScanView } from "@/features/id-cards/card-scan-view";

// The token is only known at request time, so this route renders on request instead of being prerendered.
export const instant = false;

export const metadata: Metadata = { title: "Student ID card", robots: { index: false, follow: false } };

/** What an ID card's QR code opens: the whole card, so anyone can check it is genuine. */
export default async function CardScanPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <CardScanView token={token} />;
}
