import type { Metadata } from "next";
import { LettersView } from "@/features/letters/letters-view";

export const metadata: Metadata = { title: "Outgoing Letters" };

export default function LettersPage() {
  return <LettersView />;
}
