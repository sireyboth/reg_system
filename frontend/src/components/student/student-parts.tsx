import type { ReactNode } from "react";
import { Icon, type IconComponent } from "@/components/icons";
import { cn } from "@/lib/cn";

/** Big buttons of the student pages, for <Button className> and links. */
export const STUDENT_BUTTON = "h-[54px] w-full rounded-2xl border-0 bg-primary text-[17px] font-bold text-primary-fg shadow-none hover:bg-primary-hover";
export const STUDENT_BUTTON_OUTLINE = "h-[54px] w-full rounded-2xl border-[1.5px] border-border-strong bg-transparent text-[17px] font-bold text-fg shadow-none hover:bg-surface-hover";

/** White card for lists and forms on the off-white page. */
export const STUDENT_CARD = "rounded-[24px] border border-border bg-surface px-4";

/** Two or more choices side by side; scrolls sideways when they do not fit. */
export function Segments<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 overflow-x-auto rounded-full bg-surface-muted p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn("min-h-[46px] flex-1 rounded-full px-4 text-[15px] whitespace-nowrap", o.value === value ? "bg-primary font-bold text-primary-fg" : "text-fg-muted")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** What went wrong with a form, under its fields. */
export function StudentError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-[15px] leading-[1.7] font-semibold text-danger">
      {children}
    </p>
  );
}

/** A whole-page message: nothing to show yet, or what the student has to do first. */
export function StudentNote({ icon, title, children, action }: { icon: IconComponent; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto max-w-[440px] px-2 py-12 text-center">
      <span className="mx-auto grid size-[84px] place-items-center rounded-full bg-(--app-butter) text-(--app-on)">
        <Icon icon={icon} size={40} />
      </span>
      <h2 className="mt-5 text-[21px] leading-[1.7] font-bold">{title}</h2>
      {children && <p className="mt-1 text-base leading-[1.8] text-fg-muted">{children}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
