"use client";

import { useId, type ReactNode } from "react";
import { Label } from "@/components/shadcn/label";
import { Switch as ShadSwitch } from "@/components/shadcn/switch";
import { cn } from "@/lib/cn";
import { LoadingSpinner } from "./loading-spinner";

export type SwitchProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  /** Use while an immediate-save setting is being persisted; blocks further toggles. */
  loading?: boolean;
  size?: "sm" | "md";
  className?: string;
};

/** shadcn/ui (Radix) Switch for settings that apply immediately. Use Checkbox for form values. */
export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  loading = false,
  size = "md",
  className,
}: SwitchProps) {
  const id = useId();
  return (
    <div className={cn("flex items-start justify-between gap-4", className)}>
      {(label || description) && (
        <div className="flex flex-col">
          {label && (
            <Label htmlFor={id} className="cursor-pointer leading-[inherit] text-fg">
              {label}
            </Label>
          )}
          {description && (
            <span id={`${id}-desc`} className="text-xs text-fg-muted">
              {description}
            </span>
          )}
        </div>
      )}
      <ShadSwitch
        id={id}
        size={size === "sm" ? "sm" : "default"}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        aria-describedby={description ? `${id}-desc` : undefined}
        thumbContent={loading ? <LoadingSpinner size={12} label={null} className="text-primary" /> : null}
      />
    </div>
  );
}
