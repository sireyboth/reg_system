"use client";

import { useId, type ReactNode } from "react";
import {
  Select as ShadSelect,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/shadcn/select";
import { cn } from "@/lib/cn";
import { Field, fieldDescribedBy } from "./field";

export type SelectOption = { value: string; label: string; disabled?: boolean };

export type SelectProps = {
  options: SelectOption[];
  /** Controlled value. "" shows the placeholder. */
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Submitted with a native <form> under this name. */
  name?: string;
  id?: string;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  containerClassName?: string;
  /** Accessible name when there is no visible label (e.g. a select inside a table row). */
  "aria-label"?: string;
};

/**
 * shadcn/ui (Radix) Select for choosing a form value: styled popup list, full keyboard support and
 * typeahead. Use Dropdown for action menus.
 */
export function Select({
  id,
  options,
  value,
  defaultValue,
  onValueChange,
  name,
  label,
  hint,
  error,
  placeholder = "Select…",
  required,
  disabled,
  className,
  containerClassName,
  "aria-label": ariaLabel,
}: SelectProps) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <Field id={selectId} label={label} hint={hint} error={error} required={required} className={containerClassName}>
      <ShadSelect
        value={value}
        defaultValue={defaultValue}
        onValueChange={onValueChange}
        name={name}
        required={required}
        disabled={disabled}
      >
        <SelectTrigger
          id={selectId}
          aria-label={ariaLabel}
          aria-invalid={error ? true : undefined}
          aria-describedby={fieldDescribedBy(selectId, { hint, error })}
          className={cn("w-full", className)}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent position="popper" sideOffset={6}>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </ShadSelect>
    </Field>
  );
}
