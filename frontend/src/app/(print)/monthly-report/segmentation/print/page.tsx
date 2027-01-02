import { Suspense } from "react";
import type { Metadata } from "next";
import { SegmentationPrintView } from "@/features/segmentation-report/print-view";

export const metadata: Metadata = { title: "Segmentation Report" };

export default function SegmentationPrintPage() {
  // The view reads the filters from the query string.
  return (
    <Suspense>
      <SegmentationPrintView />
    </Suspense>
  );
}
