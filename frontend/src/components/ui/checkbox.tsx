"use client";

import { useId, type ReactNode } from "react";
import { Checkbox as ShadCheckbox } from "@/components/shadcn/checkbox";
import { Label } from "@/components/shadcn/label";
import { cn } from "@/lib/cn";

export type CheckboxProps = {
  id?: string;
  label?: ReactNode;
  description?: ReactNode;
  error?: ReactNode;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** Mixed state, e.g. "select all" when only some rows are selected. Overrides `checked` visually. */
  indeterminate?: boolean;
  name?: string;
  value?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
};

/** shadcn/ui (Radix) Checkbox with label, description and error. Submits with native forms via `name`. */
export function Checkbox({
  id,
  label,
  description,
  error,
  checked,
  defaultChecked,
  onCheckedChange,
  indeterminate = false,
  name,
  value,
  required,
  disabled,
  className,
}: CheckboxProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <div className={cn("flex items-start gap-2.5", className)}>
      <ShadCheckbox
        id={inputId}
        checked={indeterminate ? "indeterminate" : checked}
        defaultChecked={defaultChecked}
        onCheckedChange={(next) => onCheckedChange?.(next === true)}
        name={name}
        value={value}
        required={required}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${inputId}-error` : description ? `${inputId}-desc` : undefined}
        className="mt-0.5"
      />
      {(label || description || error) && (
        <div className="flex flex-col">
          {label && (
            <Label htmlFor={inputId} className="cursor-pointer leading-[inherit] text-fg">
              {label}
            </Label>
          )}
          {description && (
            <span id={`${inputId}-desc`} className="text-xs text-fg-muted">
              {description}
            </span>
          )}
          {error && (
            <span id={`${inputId}-error`} className="text-xs text-danger">
              {error}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
