"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TodayReport } from "@/features/daily-statistics/today-report";
import { useActiveInView } from "@/hooks/use-active-in-view";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";

/** The report pages that belong together: one menu entry each, switched here. */
const GROUPS = [
  [
    { href: "/monthly-report/year-one", label: "Year 1 Payment" },
    { href: "/monthly-report/daily", label: "Daily Record" },
  ],
  [
    { href: "/monthly-report", label: "Monthly Report" },
    { href: "/monthly-report/management", label: "Management Summary" },
    { href: "/monthly-report/summary", label: "Student Report" },
    { href: "/monthly-report/statistics", label: "Monthly Statistics" },
    { href: "/monthly-report/trends", label: "Trends" },
    { href: "/monthly-report/segmentation", label: "Segmentation" },
  ],
  [
    { href: "/monthly-report/faculty", label: "Faculty Report" },
    { href: "/monthly-report/detail", label: "Detail by Major" },
    { href: "/monthly-report/classes", label: "Students by Class" },
  ],
];

export function ReportTabs() {
  const pathname = usePathname();
  const strip = useActiveInView<HTMLElement>(pathname);
  const { can } = useAuth();
  // Print pages and anything else under /monthly-report get no tabs.
  const group = GROUPS.find((g) => g.some((tab) => tab.href === pathname));
  if (!group) return null;

  // Not on Daily Statistics: the Year 1 board is about Year 1 only, and the Daily Record shows the day's
  // report itself, following its own batch and campus filters.
  const today = group !== GROUPS[0] && can("monthly-report.view");

  return (
    <>
    <nav ref={strip} aria-label="Reports in this group" className="tab-strip mx-auto w-full overflow-x-auto px-3 pt-4 sm:px-6 lg:px-8 print:hidden">
      <ul className="inline-flex gap-1 rounded-xl border border-border bg-surface-muted p-1">
        {group.map((tab) => (
          <li key={tab.href}>
            <Link
              href={tab.href}
              aria-current={tab.href === pathname ? "page" : undefined}
              className={cn("block whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm max-md:py-2 font-semibold transition-colors", tab.href === pathname ? "bg-primary text-primary-fg shadow-xs" : "text-fg-muted hover:bg-surface-hover hover:text-fg")}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
    {today && (
      <div className="mx-auto w-full px-3 pt-4 sm:px-6 lg:px-8 print:hidden">
        {/* A new page starts with its own grouping. */}
        <TodayReport key={pathname} group={pathname === "/monthly-report/faculty" ? "faculty" : pathname === "/monthly-report/detail" ? "major" : "batch"} />
      </div>
    )}
    </>
  );
}
