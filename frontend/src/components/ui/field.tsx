import type { ReactNode } from "react";
import { CircleExclamationPoint, Icon } from "@/components/icons";
import { Label } from "@/components/shadcn/label";
import { cn } from "@/lib/cn";

export type FieldProps = {
  id: string;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  className?: string;
  children: ReactNode;
};

/** ids for aria-describedby so inputs announce their hint and error. */
export function fieldDescribedBy(id: string, { hint, error }: { hint?: ReactNode; error?: ReactNode }) {
  return [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
}

/** shadcn/ui Label + control + hint/error layout shared by every form control. */
export function Field({ id, label, hint, error, required, className, children }: FieldProps) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      {label && (
        <Label htmlFor={id} className="gap-0.5 text-[13px] font-semibold leading-[inherit] text-fg">
          {label}
          {required && (
            <span className="text-danger" aria-hidden="true">
              *
            </span>
          )}
        </Label>
      )}
      {children}
      {error ? (
        <p id={`${id}-error`} className="flex items-start gap-1.5 text-xs text-danger animate-in fade-in-0">
          <Icon icon={CircleExclamationPoint} size={14} className="mt-0.5" />
          <span>{error}</span>
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="text-xs text-fg-muted">
            {hint}
          </p>
        )
      )}
    </div>
  );
}
