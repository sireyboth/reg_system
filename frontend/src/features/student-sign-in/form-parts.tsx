import type { ReactNode } from "react";
import { TriangleExclamationPoint } from "@/components/icons";
import { LOGIN_BUTTON } from "@/components/public";

export const SIGN_IN_BUTTON = LOGIN_BUTTON;
export const TEXT_BUTTON = "inline-flex min-h-11 items-center gap-2 rounded-xl px-1 text-sm font-semibold text-primary transition-opacity hover:underline hover:underline-offset-4 active:opacity-60";

/** What the server answered when it refused. `attempt` restarts the shake for each new refusal. */
export function Refused({ attempt, children }: { attempt: number; children: ReactNode }) {
  return (
    <div key={attempt} role="alert" className="student-shake flex items-start gap-3 rounded-2xl bg-(--st-stop) px-4 py-3 text-[15px] leading-[1.7] font-semibold text-(--st-stop-fg)">
      <TriangleExclamationPoint size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}
