import type { Metadata } from "next";
import { DataView } from "@/features/ui-library/data-view";

export const metadata: Metadata = { title: "Data & Feedback" };

export default function Page() {
  return <DataView />;
}
