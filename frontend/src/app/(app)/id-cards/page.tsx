import { Suspense } from "react";
import type { Metadata } from "next";
import { IdCardsView } from "@/features/id-cards/id-cards-view";

export const metadata: Metadata = { title: "ID Cards" };

export default function IdCardsPage() {
  // IdCardsView reads the query string (filters passed from the student list).
  return (
    <Suspense>
      <IdCardsView />
    </Suspense>
  );
}
