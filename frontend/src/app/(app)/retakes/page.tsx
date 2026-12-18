import type { Metadata } from "next";
import { RetakesView } from "@/features/retakes/retakes-view";

export const metadata: Metadata = { title: "Retake & Add Subject" };

export default function RetakesPage() {
  return <RetakesView />;
}
