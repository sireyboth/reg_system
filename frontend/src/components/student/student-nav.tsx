"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect } from "react";
import { CalendarDays, ChartColumn, House, Icon, IdCard } from "@/components/icons";
import { usePublicLang } from "@/components/public/public-language";
import { cn } from "@/lib/cn";

/**
 * Floating bar at the bottom of the phone. It is in the layout, not in the pages, so it stays while the page
 * changes and the black pill can slide to the page that was tapped (CSS: .student-nav in globals.css 5d).
 * Not on a computer (lg+), where the home page shows every service at once.
 */
export function StudentNav() {
  const { t } = usePublicLang();
  const pathname = usePathname();
  const links = [
    { href: "/home", icon: House, name: t("Home", "ទំព័រដើម") },
    { href: "/my-calendar", icon: CalendarDays, name: t("Calendar", "ប្រតិទិន") },
    { href: "/attendance-report", icon: ChartColumn, name: t("Report", "របាយការណ៍") },
    { href: "/id-photo", icon: IdCard, name: t("ID card", "កាតនិស្សិត") },
  ];
  const open = links.findIndex((l) => l.href === pathname);

  return (
    <nav aria-label={t("Main menu", "ម៉ឺនុយ")} className="student-nav pointer-events-none fixed inset-x-0 bottom-[max(0.875rem,env(safe-area-inset-bottom))] z-20 flex justify-center px-3 lg:hidden">
      <ul className="pointer-events-auto relative flex items-center gap-1.5 rounded-full bg-(--app-bar) p-1.5 shadow-[0_14px_34px_-12px_rgb(0_0_0/0.4)] backdrop-blur-md">
        {/* Every closed button has the same width, so the pill's two edges follow from its number: nothing is measured. */}
        {open >= 0 && (
          <li
            aria-hidden="true"
            className="student-nav-pill"
            style={{ left: `calc(0.375rem + ${open} * var(--step))`, right: `calc(0.375rem + ${links.length - 1 - open} * var(--step))` }}
          />
        )}
        {links.map(({ href, icon, name }, i) => (
          <li key={href} className="rounded-full bg-surface">
            <Link
              href={href}
              aria-current={i === open ? "page" : undefined}
              title={i === open ? undefined : name}
              transitionTypes={[i > open ? "nav-forward" : "nav-back"]}
              className={cn("student-nav-link", i === open ? "text-primary-fg" : "text-fg")}
            >
              <Icon icon={icon} size={21} />
              {/* A closed name has no width but stays in the page, so screen readers still say it. */}
              <span className="student-nav-name">
                <span>{name}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Slides the bar away on a screen that has no place for it: changing the password, or one subject of the report.
 * An effect, not a class in the page: Next.js keeps earlier pages hidden in the document, and only the
 * effects of the page on screen are active.
 */
export function useStudentNavHidden(hidden: boolean) {
  useLayoutEffect(() => {
    if (!hidden) return;
    document.documentElement.setAttribute("data-student-nav", "off");
    return () => document.documentElement.removeAttribute("data-student-nav");
  }, [hidden]);
}
