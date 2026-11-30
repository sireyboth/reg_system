import type { Metadata } from "next";
import { FormsView } from "@/features/ui-library/forms-view";

export const metadata: Metadata = { title: "Forms" };

export default function Page() {
  return <FormsView />;
}
