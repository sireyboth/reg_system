import type { ReactNode } from "react";
import { TriangleExclamationPoint } from "@/components/icons";
import { STUDENT_BUTTON } from "@/components/student";
import { cn } from "@/lib/cn";

export const SIGN_IN_BUTTON = cn(STUDENT_BUTTON, "student-press h-14 rounded-2xl disabled:opacity-85");
export const TEXT_BUTTON = "inline-flex min-h-12 items-center gap-2 rounded-xl px-1 text-[15px] font-semibold text-(--st-link) transition-opacity hover:underline hover:underline-offset-4 active:opacity-60";

/** What the server answered when it refused. `attempt` restarts the shake for each new refusal. */
export function Refused({ attempt, children }: { attempt: number; children: ReactNode }) {
  return (
    <div key={attempt} role="alert" className="student-shake flex items-start gap-3 rounded-2xl bg-(--st-stop) px-4 py-3 text-[15px] leading-[1.7] font-semibold text-(--st-stop-fg)">
      <TriangleExclamationPoint size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}
