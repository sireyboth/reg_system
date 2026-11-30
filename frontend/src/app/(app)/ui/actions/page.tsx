import type { Metadata } from "next";
import { ActionsView } from "@/features/ui-library/actions-view";

export const metadata: Metadata = { title: "Actions & Overlays" };

export default function Page() {
  return <ActionsView />;
}
