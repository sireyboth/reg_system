"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, ClipboardList, GraduationCap, Icon, Lock, Settings, UserCheck, type IconComponent } from "@/components/icons";
import { ButtonLink, EmptyState, PageContainer, PageHeader } from "@/components/ui";
import { LECTURER_PORTAL } from "@/config/navigation";
import { useExamAccent } from "@/features/exams/ui";
import { useActiveInView } from "@/hooks/use-active-in-view";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";

/**
 * The sections of Attendance, shown as tabs under the title. To add another kind of attendance: make
 * its page under app/(app)/attendance/<name>, wrap it in AttendanceShell and add one line here.
 */
const SECTIONS: { href: string; label: string; icon: IconComponent; permission: string }[] = [
  { href: "/attendance", label: "Classes", icon: ClipboardList, permission: "attendance.view" },
  { href: "/attendance/schedule", label: "Schedule", icon: CalendarDays, permission: "attendance.create" },
  { href: "/attendance/lecturers", label: "Lecturers", icon: UserCheck, permission: "attendance.create" },
  { href: "/attendance/report-cards", label: "Report cards", icon: GraduationCap, permission: "attendance.create" },
  { href: "/attendance/settings", label: "Settings", icon: Settings, permission: "attendance.create" },
];

/** Glass page: a soft glow behind, and the cards on it slightly see-through (.att-glass in globals.css). */
export function AttendancePage({ children }: { children: ReactNode }) {
  useExamAccent();
  return (
    <PageContainer width="full" className="att-glass relative isolate min-h-[calc(100dvh-var(--topbar-height))]">
      <div className="idc-backdrop" aria-hidden="true">
        <div />
      </div>
      <div className="mx-auto w-full max-w-[1600px]">{children}</div>
    </PageContainer>
  );
}

/** Frame of every Attendance section: title and section tabs. */
export function AttendanceShell({ description, actions, children }: { description?: string; actions?: ReactNode; children: ReactNode }) {
  const pathname = usePathname();
  const { can, user } = useAuth();
  const sections = SECTIONS.filter((s) => can(s.permission));
  const strip = useActiveInView<HTMLElement>(pathname);
  // The route guard only knows /attendance; office sections typed in the address bar are stopped here.
  const allowed = can(SECTIONS.find((s) => s.href === pathname)?.permission);

  return (
    <AttendancePage>
        <PageHeader titleInTabs={sections.length > 1} title={user?.is_lecturer ? LECTURER_PORTAL : "Attendance Management"} description={allowed && description ? <span className="max-sm:hidden">{description}</span> : undefined} actions={allowed ? actions : undefined} />
        {/* A lecturer has one section only, so there is nothing to switch to. */}
        {sections.length > 1 && (
          <nav ref={strip} aria-label="Attendance sections" className="tab-strip mb-5 flex max-md:-mx-3 max-md:px-3 gap-1 overflow-x-auto border-b border-border">
            {sections.map((s) => {
              const on = pathname === s.href;
              return (
                <Link
                  key={s.href}
                  href={s.href}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "-mb-px inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3 text-sm transition-colors",
                    on ? "border-primary font-semibold text-fg" : "border-transparent text-fg-muted hover:text-fg",
                  )}
                >
                  <Icon icon={s.icon} size={16} />
                  {s.label}
                </Link>
              );
            })}
          </nav>
        )}
        {allowed ? (
          children
        ) : (
          <EmptyState
            icon={Lock}
            title="This page is for the Registrar's Office"
            action={
              <ButtonLink href="/attendance" variant="outline">
                Go to my classes
              </ButtonLink>
            }
          />
        )}
    </AttendancePage>
  );
}
