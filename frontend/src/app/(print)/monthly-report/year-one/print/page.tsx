import { Suspense } from "react";
import type { Metadata } from "next";
import { BoardPrintView } from "@/features/daily-statistics/print-views";

export const metadata: Metadata = { title: "Year 1 Payment" };

export default function Page() {
  // The view reads the filters from the query string.
  return (
    <Suspense>
      <BoardPrintView />
    </Suspense>
  );
}
