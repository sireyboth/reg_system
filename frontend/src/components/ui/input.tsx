"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { Icon, type IconComponent } from "@/components/icons";
import { Input as ShadInput } from "@/components/shadcn/input";
import { cn } from "@/lib/cn";
import { Field, fieldDescribedBy } from "./field";

export type InputProps = Omit<ComponentProps<"input">, "size"> & {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  leftIcon?: IconComponent;
  /** Element rendered inside the right edge (e.g. a toggle button). Must fit in 36px. */
  rightSlot?: ReactNode;
  containerClassName?: string;
};

/** shadcn/ui Input wrapped in Field (label, hint, error) with optional icon and right slot. */
export function Input({
  id,
  label,
  hint,
  error,
  leftIcon,
  rightSlot,
  required,
  className,
  containerClassName,
  ...props
}: InputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;

  return (
    <Field id={inputId} label={label} hint={hint} error={error} required={required} className={containerClassName}>
      <div className="relative">
        {leftIcon && (
          <Icon
            icon={leftIcon}
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle"
          />
        )}
        <ShadInput
          id={inputId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={fieldDescribedBy(inputId, { hint, error })}
          className={cn(leftIcon && "pl-9", rightSlot && "pr-9", className)}
          {...props}
        />
        {rightSlot && <div className="absolute inset-y-0 right-0.5 flex items-center">{rightSlot}</div>}
      </div>
    </Field>
  );
}
