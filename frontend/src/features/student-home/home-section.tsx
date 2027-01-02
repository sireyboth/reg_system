import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** One titled part of the home page. */
export function Section({ title, aside, className, children }: { title: string; aside?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={cn("flex min-w-0 flex-col", className)}>
      <div className="mb-2.5 flex min-h-9 items-center justify-between gap-3">
        <h2 className="text-lg leading-[1.7] font-bold lg:text-xl">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
