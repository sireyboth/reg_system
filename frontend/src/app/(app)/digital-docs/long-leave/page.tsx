import type { Metadata } from "next";
import { RequestsView } from "@/features/digital-docs/requests-view";

export const metadata: Metadata = { title: "Long Leave requests" };

export default function LongLeaveRequestsPage() {
  return <RequestsView type="long_leave" />;
}
