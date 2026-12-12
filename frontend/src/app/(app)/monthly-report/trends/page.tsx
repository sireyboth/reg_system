import type { Metadata } from "next";
import { TrendsView } from "@/features/monthly-report/trends-view";

export const metadata: Metadata = { title: "Enrollment Trends" };

export default function EnrollmentTrendsPage() {
  return <TrendsView />;
}
