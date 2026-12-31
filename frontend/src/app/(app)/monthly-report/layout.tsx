import type { ReactNode } from "react";
import { ReportTabs } from "@/features/monthly-report/report-tabs";

export default function ReportsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <ReportTabs />
      {children}
    </>
  );
}
