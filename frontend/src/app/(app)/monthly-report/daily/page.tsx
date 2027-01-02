import type { Metadata } from "next";
import { DailyView } from "@/features/daily-statistics/daily-view";

export const metadata: Metadata = { title: "Daily Record" };

export default function Page() {
  return <DailyView />;
}
