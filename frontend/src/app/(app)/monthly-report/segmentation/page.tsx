import type { Metadata } from "next";
import { SegmentationView } from "@/features/segmentation-report/segmentation-view";

export const metadata: Metadata = { title: "Segmentation" };

export default function SegmentationPage() {
  return <SegmentationView />;
}
