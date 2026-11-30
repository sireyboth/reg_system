import * as React from "react"
import { cn } from "@/lib/utils"

/** Shared look for text-like controls (Input, SelectTrigger, SearchInput). */
const inputClasses = cn(
  "h-9 w-full min-w-0 rounded-lg border border-border-strong bg-[var(--input-bg)] px-3 text-sm text-fg outline-none",
  "transition-[border-color,box-shadow,background-color] duration-[var(--duration-fast)]",
  "placeholder:text-fg-subtle selection:bg-primary selection:text-primary-foreground",
  "file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-fg",
  "hover:border-fg-subtle focus-visible:border-fg-muted focus-visible:ring-[3px] focus-visible:ring-ring/15",
  "disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-fg-subtle read-only:bg-surface-muted",
  "aria-invalid:border-destructive aria-invalid:hover:border-destructive aria-invalid:focus-visible:border-destructive aria-invalid:focus-visible:ring-destructive/25"
)

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(inputClasses, className)}
      {...props}
    />
  )
}

export { Input, inputClasses }
