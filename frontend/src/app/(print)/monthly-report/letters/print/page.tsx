import { Suspense } from "react";
import type { Metadata } from "next";
import { MonthlyLettersPrintView } from "@/features/monthly-letters/letters-print-view";

export const metadata: Metadata = { title: "Certificate Letters" };

export default function MonthlyLettersPrintPage() {
  // The view reads the month and campus from the query string.
  return (
    <Suspense>
      <MonthlyLettersPrintView />
    </Suspense>
  );
}
