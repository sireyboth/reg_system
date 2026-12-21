import type { Metadata, Viewport } from "next";
import { AttendView } from "@/features/attendance/attend-view";

// The session code and token are only known at request time.
export const instant = false;

export const metadata: Metadata = { title: "ស្រង់វត្តមាន · Class attendance", robots: { index: false, follow: false } };

export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false };

/** What the lecturer's attendance QR code opens on a student's phone. */
export default async function AttendPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ t?: string }> }) {
  const [{ code }, { t }] = await Promise.all([params, searchParams]);
  return <AttendView session={code} token={typeof t === "string" ? t : ""} />;
}
