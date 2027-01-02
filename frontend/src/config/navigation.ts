import { Activity, ArrowLeftRight, Award, CalendarCheck, CalendarClock, DoorOpen, FilePenLine, FileStack, FileText, BookOpen, Building, CalendarDays, ChevronsRight, ChartColumn, ClipboardCheck, ClipboardList, KeyRound, Server, GraduationCap, House, IdCard, LayoutDashboard, MessageSquareWarning, RotateCcw, Settings, Shapes, ScrollText, ShieldCheck, UserCheck, Users, type IconComponent } from "@/components/icons";
import { hasPermission } from "@/lib/auth/permissions";
import type { User } from "@/lib/auth/types";

/**
 * SINGLE SOURCE OF TRUTH for the sidebar, breadcrumbs and route permissions.
 * To add a module:
 *   1. add the menu to backend/config/permissions.php and run `php artisan permissions:sync`
 *   2. add an entry here with `permission: "<menu>.view"`
 *   3. create the route under src/app/(app)/ and protect its API routes with `permission:` middleware
 * Nothing in the sidebar or the route guard needs to change.
 */

type NavBase = {
  id: string;
  label: string;
  /**
   * Permission needed to see the menu AND open its route (and every route below it). The
   * RouteGuard blocks direct URL access; the backend enforces the same key on the API.
   */
  permission?: string;
};

export type NavLinkItem = NavBase & {
  type: "link";
  href: string;
  /** The name a lecturer sees instead of `label`. */
  lecturerLabel?: string;
  icon?: IconComponent; // required at top level, optional for nested children
  /** `exact` for "/" so it is not active on every page. Default: prefix match. */
  match?: "exact" | "prefix";
  /** Pages below `href` that have their own menu, so this link is not active on them. */
  except?: string[];
  /** Other addresses that belong to this entry. */
  also?: string[];
  badge?: string;
};

export type NavGroupItem = NavBase & {
  type: "group";
  icon: IconComponent;
  children: NavLinkItem[];
};

export type NavItem = NavLinkItem | NavGroupItem;

export type NavSection = {
  id: string;
  /** Small heading above the section (hidden in the icon rail). */
  label?: string;
  /** Shown beside the heading. */
  icon?: IconComponent;
  items: NavItem[];
};

/** Name of the lecturers' own portal: on their sign-in page, menu and page title. The office sees "Attendance Management". */
export const LECTURER_PORTAL = "STUDENT ROSTER";

export const navigation: NavSection[] = [
  {
    id: "main",
    items: [
      {
        type: "link",
        id: "dashboard",
        label: "Dashboard",
        href: "/",
        icon: LayoutDashboard,
        match: "exact",
        permission: "dashboard.view",
      },
    ],
  },
  {
    id: "students",
    label: "Student Management",
    icon: UserCheck,
    items: [
      { type: "link", id: "students", label: "Students", href: "/students", icon: GraduationCap, permission: "students.view" },
      { type: "link", id: "student-moves", label: "Move Students", href: "/student-moves", icon: ChevronsRight, permission: "student-moves.view" },
      { type: "link", id: "campus-transfers", label: "Campus Transfer", href: "/campus-transfers", icon: ArrowLeftRight, permission: "campus-transfers.view" },
      { type: "link", id: "academic-setup", label: "Academic Setup", href: "/academic-setup", icon: Building, permission: "academic-setup.view" },
      { type: "link", id: "id-cards", label: "ID Cards", href: "/id-cards", icon: IdCard, permission: "id-cards.view" },
      { type: "link", id: "retakes", label: "Retake & Add Subject", href: "/retakes", icon: RotateCcw, permission: "retakes.view" },
      { type: "link", id: "student-home", label: "Student Home Page", href: "/student-home", icon: House, permission: "student-home.view" },
      { type: "link", id: "student-problems", label: "Student's Problem", href: "/student-problems", icon: MessageSquareWarning, permission: "student-problems.view" },
    ],
  },
  {
    id: "lecturers",
    label: "Attendance Management",
    icon: Users,
    items: [
      { type: "link", id: "attendance", label: "Attendance", lecturerLabel: LECTURER_PORTAL, href: "/attendance", except: ["/attendance/lecturers", "/attendance/schedule", "/attendance/report-cards"], icon: ClipboardList, permission: "attendance.view" },
      { type: "link", id: "attendance-lecturers", label: "Lecturers", href: "/attendance/lecturers", icon: UserCheck, permission: "attendance.create" },
      { type: "link", id: "attendance-schedule", label: "Class Schedule", href: "/attendance/schedule", icon: CalendarDays, permission: "attendance.create" },
      { type: "link", id: "attendance-report-cards", label: "Report Cards", href: "/attendance/report-cards", icon: GraduationCap, permission: "attendance.create" },
      { type: "link", id: "academic-calendar", label: "Academic Calendar", href: "/academic-calendar", icon: CalendarCheck, permission: "attendance.view" },
    ],
  },
  {
    // The Registrar's Office annual work plan: everyone reads all of it, each unit edits its own page.
    id: "awp",
    label: "REG-AWP",
    icon: ClipboardCheck,
    items: [
      { type: "link", id: "awp-dashboard", label: "AWP Dashboard", href: "/awp", icon: LayoutDashboard, match: "exact", permission: "awp.view" },
      { type: "link", id: "awp-plan", label: "REG AWP", href: "/awp/plan", icon: ClipboardList, permission: "awp.view" },
      { type: "link", id: "awp-report", label: "AWP Report", href: "/awp/report", icon: ChartColumn, permission: "awp.view" },
      { type: "link", id: "awp-unit-5", label: "Certificate & ID Card", href: "/awp/unit/5", icon: Users, permission: "awp.view" },
      { type: "link", id: "awp-unit-1", label: "Enrollment & Statistics", href: "/awp/unit/1", icon: Users, permission: "awp.view" },
      { type: "link", id: "awp-unit-4", label: "Exam Affairs", href: "/awp/unit/4", icon: Users, permission: "awp.view" },
      { type: "link", id: "awp-unit-3", label: "Grading", href: "/awp/unit/3", icon: Users, permission: "awp.view" },
      { type: "link", id: "awp-unit-6", label: "Office Management", href: "/awp/unit/6", icon: Users, permission: "awp.view" },
    ],
  },
  {
    id: "reports",
    label: "Reports",
    icon: Activity,
    items: [
      // Each entry is a group of pages, switched by the tabs at the top (features/monthly-report/report-tabs.tsx).
      { type: "link", id: "daily-statistics", label: "Daily Statistics", href: "/monthly-report/year-one", icon: Activity, also: ["/monthly-report/daily"], permission: "monthly-report.view" },
      { type: "link", id: "monthly-report", label: "Monthly Reports", href: "/monthly-report", icon: ChartColumn, except: ["/monthly-report/year-one", "/monthly-report/daily", "/monthly-report/letters", "/monthly-report/faculty", "/monthly-report/detail", "/monthly-report/classes"], permission: "monthly-report.view" },
      { type: "link", id: "faculty-report", label: "Faculty & Major", href: "/monthly-report/faculty", icon: GraduationCap, also: ["/monthly-report/detail", "/monthly-report/classes"], permission: "monthly-report.view" },
      { type: "link", id: "certificate-letters", label: "Certificate Letters", href: "/monthly-report/letters", icon: FileText, permission: "monthly-report.view" },
    ],
  },
  {
    id: "exams",
    label: "Examinations",
    icon: ClipboardCheck,
    items: [
      { type: "link", id: "exam-periods", label: "Exam Periods", href: "/exams", icon: CalendarDays, permission: "exam-periods.view" },
      { type: "link", id: "exam-setup", label: "Exam Setup", href: "/exam-setup", icon: BookOpen, permission: "exam-setup.view" },
    ],
  },
  {
    id: "certificates",
    label: "Certificates",
    icon: Award,
    items: [
      { type: "link", id: "certificates", label: "Certificates", href: "/certificates", icon: FileText, permission: "certificates.view" },
      { type: "link", id: "letters", label: "Outgoing Letters", href: "/letters", icon: FileText, permission: "letters.view" },
    ],
  },
  {
    // Requests students send from the /docs portal; approve or reject them here.
    id: "digital-docs",
    label: "Digital Docs",
    icon: FileStack,
    items: [
      { type: "link", id: "drop-out-requests", label: "Drop Out", href: "/digital-docs/drop-out", icon: DoorOpen, permission: "digital-docs.view" },
      { type: "link", id: "long-leave-requests", label: "Long Leave Request", href: "/digital-docs/long-leave", icon: CalendarClock, permission: "digital-docs.view" },
      { type: "link", id: "contracts", label: "Contract", href: "/digital-docs/contracts", icon: FilePenLine, permission: "contracts.view" },
    ],
  },
  {
    id: "admin",
    label: "Administration",
    icon: KeyRound,
    items: [
      { type: "link", id: "users", label: "Users", href: "/admin/users", icon: Users, permission: "users.view" },
      { type: "link", id: "roles", label: "Roles & Permissions", href: "/admin/roles", icon: ShieldCheck, permission: "roles.view" },
      { type: "link", id: "audit-log", label: "Audit Log", href: "/admin/audit-log", icon: ScrollText, permission: "audit-log.view" },
    ],
  },
  {
    id: "system",
    label: "System",
    icon: Server,
    items: [
      {
        type: "group",
        id: "ui-library",
        label: "UI Library",
        icon: Shapes,
        permission: "ui-library.view",
        children: [
          { type: "link", id: "ui-actions", label: "Actions & Overlays", href: "/ui/actions" },
          { type: "link", id: "ui-forms", label: "Forms", href: "/ui/forms" },
          { type: "link", id: "ui-data", label: "Data & Feedback", href: "/ui/data" },
        ],
      },
      { type: "link", id: "settings", label: "Settings", href: "/settings", icon: Settings, permission: "settings.view" },
    ],
  },
];

export function isLinkActive(item: NavLinkItem, pathname: string): boolean {
  if (item.match === "exact" || item.href === "/") return pathname === item.href;
  const under = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  return (under(item.href) && !item.except?.some(under)) || (item.also?.some(under) ?? false);
}

export function isGroupActive(group: NavGroupItem, pathname: string): boolean {
  return group.children.some((child) => isLinkActive(child, pathname));
}

/** Removes items the user lacks permission for, and groups left without children. */
export function filterNavigation(sections: NavSection[], user: User | null): NavSection[] {
  const allowed = (item: NavBase) => hasPermission(user, item.permission);
  return sections
    .map((section) => ({
      ...section,
      // A lecturer has few menus, so they need no heading above them.
      label: user?.is_lecturer ? undefined : section.label,
      items: section.items
        .filter(allowed)
        .map((item) => (item.type === "group" ? { ...item, children: item.children.filter(allowed) } : { ...item, label: navLabel(item, user) }))
        .filter((item) => item.type === "link" || item.children.length > 0),
    }))
    .filter((section) => section.items.length > 0);
}

/**
 * Menus matching every word of `query`, in their own name or their section's ("attendance" lists the
 * whole Attendance Management section). A group's links are listed on their own, so none stays folded away.
 */
export function searchNavigation(sections: NavSection[], query: string): NavSection[] {
  const words = searchWords(query);
  if (words.length === 0) return sections;
  return sections
    .map((section) => ({
      ...section,
      items: section.items.flatMap((item) => {
        const links = item.type === "link" ? [item] : item.children.map((child) => ({ ...child, icon: child.icon ?? item.icon }));
        const parents = `${section.label ?? ""} ${item.type === "group" ? item.label : ""}`;
        return links.filter((link) => hasWords(`${parents} ${link.label}`, words));
      }),
    }))
    .filter((section) => section.items.length > 0);
}

/** The page Enter opens: a menu whose own name matches comes before one listed only because of its section. */
export function getBestMatchHref(sections: NavSection[], query: string): string | null {
  const words = searchWords(query);
  if (words.length === 0) return null;
  const links = searchNavigation(sections, query).flatMap((section) => section.items).filter((item) => item.type === "link");
  return (links.find((link) => hasWords(link.label, words)) ?? links[0])?.href ?? null;
}

const searchWords = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);
const hasWords = (text: string, words: string[]) => words.every((word) => text.toLowerCase().includes(word));

const navLabel = (item: NavLinkItem, user: User | null) => (user?.is_lecturer && item.lecturerLabel) || item.label;

/**
 * Every permission required to open `pathname` (a group's and its child's), or null when the
 * path belongs to no menu. Deeper routes such as /admin/users/42 inherit their menu's permission.
 */
export function getRoutePermissions(pathname: string): string[] | null {
  for (const section of navigation) {
    for (const item of section.items) {
      if (item.type === "link" && isLinkActive(item, pathname)) {
        return item.permission ? [item.permission] : [];
      }
      if (item.type === "group") {
        const child = item.children.find((c) => isLinkActive(c, pathname));
        if (child) return [item.permission, child.permission].filter((p): p is string => !!p);
      }
    }
  }
  return null;
}

/** First menu the user may open — where to send someone who cannot see the dashboard. */
export function getFirstAllowedHref(user: User | null): string | null {
  for (const section of filterNavigation(navigation, user)) {
    for (const item of section.items) {
      if (item.type === "link") return item.href;
      if (item.children[0]) return item.children[0].href;
    }
  }
  return null;
}

/** Menus for the bottom bar on phones, most used first, with a name short enough for it. */
const TAB_NAMES: Record<string, string> = {
  dashboard: "Home",
  students: "Students",
  attendance: "Attendance",
  "monthly-report": "Reports",
  "id-cards": "ID Cards",
  "exam-periods": "Exams",
  letters: "Letters",
  certificates: "Certificates",
  "academic-calendar": "Calendar",
  "awp-dashboard": "Work Plan",
  contracts: "Contracts",
  "student-problems": "Problems",
  retakes: "Retake",
  users: "Users",
  settings: "Settings",
};

/** The first 4 of TAB_NAMES the user may open; the bar's fifth button is the whole menu. */
export function getTabLinks(user: User | null): (NavLinkItem & { tabLabel: string })[] {
  const links = filterNavigation(navigation, user).flatMap((section) => section.items).filter((item) => item.type === "link");
  return Object.entries(TAB_NAMES)
    .flatMap(([id, name]) => {
      const link = links.find((item) => item.id === id);
      return link ? [{ ...link, tabLabel: name }] : [];
    })
    .slice(0, 4);
}

/**
 * Where the back arrow of a phone goes: from one record or a form (/students/12, /students/new) to its
 * list, from editing a student to the student. Null on a page that has its own menu entry.
 */
export function getBackHref(pathname: string): string | null {
  const student = pathname.match(/^\/students\/\d+(?=\/edit$)/);
  if (student) return student[0];
  const list = getBreadcrumbs(pathname).at(-1)?.href;
  return list && list !== pathname && /\/(\d+|new|edit)$/.test(pathname) ? list : null;
}

/** Breadcrumb trail for a pathname, derived from the navigation tree. */
export function getBreadcrumbs(pathname: string, user: User | null = null): { label: string; href?: string }[] {
  for (const section of navigation) {
    for (const item of section.items) {
      if (item.type === "link" && isLinkActive(item, pathname)) {
        return [{ label: navLabel(item, user), href: item.href }];
      }
      if (item.type === "group") {
        const child = item.children.find((c) => isLinkActive(c, pathname));
        if (child) return [{ label: item.label }, { label: child.label, href: child.href }];
      }
    }
  }
  return [];
}
