import type { Metadata, Viewport } from "next";
import { StudentPage } from "@/components/student";
import { PhotoUploadView } from "@/features/id-cards/photo-upload-view";

export const metadata: Metadata = { title: "ប្រព័ន្ធគ្រប់គ្រងកាតនិស្សិត · Student ID Card System" };

/**
 * Behaves like a phone app: no zooming, so the page cannot be pinched or slid sideways while the
 * student uses it. Text inputs are 16 px, so iPhones don't zoom in when a field is focused either.
 */
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false };

export default function IdPhotoPage() {
  return (
    <StudentPage>
      <PhotoUploadView />
    </StudentPage>
  );
}
