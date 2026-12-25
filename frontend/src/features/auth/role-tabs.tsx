"use client";

import Link from "next/link";
import { GraduationCap, Icon, ShieldCheck, UserCheck, type IconComponent } from "@/components/icons";
import { cn } from "@/lib/cn";
import type { SignInRole } from "@/lib/auth/redirect";

/** The three doors into the system. Each has its own page, its own kind of user name and its own first page. */
export const ROLES: Record<SignInRole, { href: string; label: string; km: string; icon: IconComponent }> = {
  student: { href: "/student", label: "Student", km: "និស្សិត", icon: GraduationCap },
  lecturer: { href: "/lecturer", label: "Lecturer", km: "សាស្ត្រាចារ្យ", icon: UserCheck },
  staff: { href: "/login", label: "Office", km: "ការិយាល័យ", icon: ShieldCheck },
};

/** On top of every sign-in page: which one this is, and the way to the other two. */
export function RoleTabs({ role }: { role: SignInRole }) {
  return (
    <nav aria-label="Who is signing in" className="mb-6 grid grid-cols-3 gap-1.5 rounded-2xl border border-border/70 bg-white/40 p-1.5 dark:bg-white/5">
      {(Object.keys(ROLES) as SignInRole[]).map((id) => {
        const on = id === role;
        return (
          <Link
            key={id}
            href={ROLES[id].href}
            replace
            aria-current={on ? "page" : undefined}
            className={cn(
              "flex min-h-16 flex-col items-center justify-center rounded-xl px-1 py-2 text-center transition-colors",
              on ? "bg-primary text-primary-fg shadow-md" : "text-fg-muted hover:bg-white/60 hover:text-fg dark:hover:bg-white/10",
            )}
          >
            <Icon icon={ROLES[id].icon} size={18} />
            <span className="mt-1 text-[13px] font-semibold leading-tight">{ROLES[id].label}</span>
            <span className="text-[11px] leading-snug opacity-85">{ROLES[id].km}</span>
          </Link>
        );
      })}
    </nav>
  );
}
