"use client";

import type { ClipboardEvent, FocusEvent, KeyboardEvent, ReactNode, Ref } from "react";
import { cn } from "@/lib/cn";

/** The small labelled text box of a score card. Extra props let CourseInput add its suggestion list and ARIA attributes. */
export function MiniInput({
  label,
  value,
  onChange,
  onPaste,
  onBlur,
  onKeyDown,
  highlight,
  error,
  hint,
  disabled,
  inputMode,
  maxLength,
  adornment,
  id,
  inputRef,
  inputProps,
  children,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onPaste?: (e: ClipboardEvent<HTMLInputElement>) => void;
  onBlur?: (e: FocusEvent<HTMLInputElement>) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  highlight?: boolean;
  error?: string;
  /** A quiet note under the box (not an error). */
  hint?: string;
  disabled?: boolean;
  inputMode?: "decimal";
  maxLength?: number;
  adornment?: ReactNode;
  id?: string;
  inputRef?: Ref<HTMLInputElement>;
  inputProps?: Record<string, string | boolean | undefined>;
  /** Rendered inside the positioned wrapper of the box (a dropdown). */
  children?: ReactNode;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-xs font-medium text-fg-muted">{label}</span>
      <div className="relative">
        <input
          id={id}
          ref={inputRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPaste={onPaste}
          onBlur={onBlur}
          onKeyDown={onKeyDown}
          disabled={disabled}
          inputMode={inputMode}
          maxLength={maxLength}
          aria-invalid={error ? true : undefined}
          {...inputProps}
          className={cn(
            "h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-70",
            error && "border-danger",
            highlight && "border-primary ring-2 ring-primary/30",
            adornment && "pr-11",
          )}
        />
        {adornment && <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center">{adornment}</span>}
        {children}
      </div>
      {error && <span className="text-xs text-danger">{error}</span>}
      {!error && hint && <span className="text-xs text-fg-muted">{hint}</span>}
    </label>
  );
}
