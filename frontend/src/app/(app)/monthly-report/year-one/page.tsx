import type { Metadata } from "next";
import { BoardView } from "@/features/daily-statistics/board-view";

export const metadata: Metadata = { title: "Year 1 Payment" };

export default function Page() {
  return <BoardView />;
}
