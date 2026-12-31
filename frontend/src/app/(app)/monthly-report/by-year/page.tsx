import type { Metadata } from "next";
import { ByYearView } from "@/features/enrollment-by-year/by-year-view";

export const metadata: Metadata = { title: "Students by Year" };

export default function ByYearPage() {
  return <ByYearView />;
}
