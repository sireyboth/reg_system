import type { Metadata } from "next";
import { MajorDetailView } from "@/features/monthly-report/major-detail-view";

export const metadata: Metadata = { title: "Detail by Major" };

export default function MajorDetailPage() {
  return <MajorDetailView />;
}
