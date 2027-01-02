import type { Metadata } from "next";
import { MonthlyLettersView } from "@/features/monthly-letters/letters-view";

export const metadata: Metadata = { title: "Certificate Letters" };

export default function MonthlyLettersPage() {
  return <MonthlyLettersView />;
}
