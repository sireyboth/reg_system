import type { Metadata } from "next";
import { AwpDashboardView } from "@/features/awp/dashboard-view";

export const metadata: Metadata = { title: "REG-AWP Dashboard" };

export default function Page() {
  return <AwpDashboardView />;
}
