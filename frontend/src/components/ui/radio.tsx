"use client";

import { useId, type ReactNode } from "react";
import { Label } from "@/components/shadcn/label";
import { RadioGroup as ShadRadioGroup, RadioGroupItem } from "@/components/shadcn/radio-group";
import { cn } from "@/lib/cn";

export type RadioOption<T extends string = string> = {
  value: T;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
};

export type RadioGroupProps<T extends string = string> = {
  name?: string;
  legend?: ReactNode;
  options: RadioOption<T>[];
  value: T;
  onChange: (value: T) => void;
  orientation?: "vertical" | "horizontal";
  error?: ReactNode;
  disabled?: boolean;
  className?: string;
};

/** shadcn/ui (Radix) RadioGroup: roving focus with arrow keys, labelled by `legend`. */
export function RadioGroup<T extends string = string>({
  name,
  legend,
  options,
  value,
  onChange,
  orientation = "vertical",
  error,
  disabled,
  className,
}: RadioGroupProps<T>) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {legend && (
        <div id={`${id}-legend`} className="mb-2 text-sm font-medium text-fg">
          {legend}
        </div>
      )}
      <ShadRadioGroup
        name={name}
        value={value}
        onValueChange={(next) => onChange(next as T)}
        orientation={orientation}
        disabled={disabled}
        aria-labelledby={legend ? `${id}-legend` : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn("flex gap-3", orientation === "vertical" ? "flex-col" : "flex-row flex-wrap gap-x-6")}
      >
        {options.map((option) => {
          const itemId = `${id}-${option.value}`;
          return (
            <div key={option.value} className="flex items-start gap-2.5">
              <RadioGroupItem
                id={itemId}
                value={option.value}
                disabled={option.disabled}
                aria-describedby={option.description ? `${itemId}-desc` : undefined}
                className="mt-0.5"
              />
              <div className="flex flex-col">
                <Label htmlFor={itemId} className="cursor-pointer leading-[inherit] text-fg">
                  {option.label}
                </Label>
                {option.description && (
                  <span id={`${itemId}-desc`} className="text-xs text-fg-muted">
                    {option.description}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </ShadRadioGroup>
      {error && (
        <p id={`${id}-error`} className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
