import type { Metadata } from "next";
import { RequestsView } from "@/features/digital-docs/requests-view";

export const metadata: Metadata = { title: "Drop Out requests" };

export default function DropOutRequestsPage() {
  return <RequestsView type="drop_out" />;
}
