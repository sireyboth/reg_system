import { CalendarClock, CircleCheck, CircleX, DoorOpen, Hourglass, type IconComponent } from "@/components/icons";
import { cn } from "@/lib/cn";
import type { RequestStatus, RequestType } from "./api";

type Bilingual = { en: string; km: string };

/**
 * The two request forms. `acknowledgement` is the box the student must tick before sending: the
 * office's own wording, in both languages (shown together, whatever language the page is in).
 */
export const REQUEST_TYPES: Record<RequestType, { icon: IconComponent; title: Bilingual; description: Bilingual; acknowledgement: Bilingual }> = {
  drop_out: {
    icon: DoorOpen,
    title: { en: "Drop Out", km: "ពាក្យសុំឈប់សិក្សា" },
    description: { en: "Ask to stop studying at the university.", km: "ស្នើសុំឈប់សិក្សានៅសាកលវិទ្យាល័យ។" },
    acknowledgement: {
      en: "I understand I am asking to stop studying at Western University.",
      km: "ខ្ញុំយល់ថា ខ្ញុំកំពុងដាក់ពាក្យសុំឈប់សិក្សានៅសាកលវិទ្យាល័យវេស្ទើន",
    },
  },
  long_leave: {
    icon: CalendarClock,
    title: { en: "Long Leave Request", km: "ពាក្យសុំច្បាប់ឈប់សម្រាករយៈពេលវែង" },
    description: { en: "Ask for a long break from your studies.", km: "ស្នើសុំឈប់សម្រាកពីការសិក្សារយៈពេលវែង។" },
    acknowledgement: {
      en: "I understand I am asking for a long leave from my studies at Western University.",
      km: "ខ្ញុំយល់ថា ខ្ញុំកំពុងដាក់ពាក្យសុំច្បាប់ឈប់សម្រាករយៈពេលវែងពីការសិក្សានៅសាកលវិទ្យាល័យវេស្ទើន",
    },
  },
};

export const REQUEST_STATUSES: Record<RequestStatus, { icon: IconComponent; label: Bilingual; tone: "warning" | "success" | "danger" }> = {
  pending: { icon: Hourglass, label: { en: "Waiting for review", km: "កំពុងរង់ចាំពិនិត្យ" }, tone: "warning" },
  approved: { icon: CircleCheck, label: { en: "Approved", km: "បានអនុម័ត" }, tone: "success" },
  rejected: { icon: CircleX, label: { en: "Rejected", km: "បានបដិសេធ" }, tone: "danger" },
};

const TONE_CLASS = {
  warning: "bg-warning-soft text-warning-soft-fg ring-warning/20",
  success: "bg-success-soft text-success-soft-fg ring-success/20",
  danger: "bg-danger-soft text-danger-soft-fg ring-danger/20",
} as const;

/** Status pill; `label` is already in the page's language. */
export function StatusPill({ status, label, size = "md", className }: { status: RequestStatus; label: string; size?: "sm" | "md"; className?: string }) {
  const meta = REQUEST_STATUSES[status];
  const StatusIcon = meta.icon;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full font-semibold ring-1 ring-inset",
        size === "sm" ? "px-2.5 py-0.5 text-xs" : "px-3 py-1 text-sm",
        TONE_CLASS[meta.tone],
        className,
      )}
    >
      <StatusIcon size={size === "sm" ? 13 : 15} aria-hidden="true" />
      {label}
    </span>
  );
}

/** Today as YYYY-MM-DD in the phone's own time zone (not UTC, which is yesterday before 7 am in Cambodia). */
export function todayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Long Leave: the return date is at least this many days after the request date (backend StudentRequest::LONG_LEAVE_MIN_DAYS). */
export const LONG_LEAVE_MIN_DAYS = 2;

/** YYYY-MM-DD plus `days`, counted on the calendar (no time zone shifts). */
export function addDaysIso(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return next.toISOString().slice(0, 10);
}
