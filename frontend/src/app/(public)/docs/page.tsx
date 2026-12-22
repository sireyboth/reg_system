import type { Metadata, Viewport } from "next";
import { DocsPortalView } from "@/features/digital-docs/docs-portal-view";

export const metadata: Metadata = { title: "ឯកសារឌីជីថល · Digital Docs", robots: { index: false, follow: false } };

/** Behaves like a phone app (same as /id-photo): text inputs are 16 px, so phones don't zoom in on focus. */
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1 };

/** Student portal: sign in, send a Drop Out / Long Leave request, follow its status. */
export default function DocsPortalPage() {
  return <DocsPortalView />;
}
