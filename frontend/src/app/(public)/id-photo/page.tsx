import type { Metadata } from "next";
import { PhotoUploadView } from "@/features/id-cards/photo-upload-view";

export const metadata: Metadata = { title: "Upload your ID card photo" };

export default function IdPhotoPage() {
  return <PhotoUploadView />;
}
