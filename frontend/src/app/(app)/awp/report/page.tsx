import type { Metadata } from "next";
import { AwpReportView } from "@/features/awp/report-view";

export const metadata: Metadata = { title: "REG-AWP Report" };

export default function Page() {
  return <AwpReportView />;
}
