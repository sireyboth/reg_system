import { redirect } from "next/navigation";

/** "Students by Year" is now part of the Faculty Report; old links still work. */
export default function ByYearPage() {
  redirect("/monthly-report/faculty");
}
