import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

/*
 * shadcn/ui Button, restyled with the app's design tokens. Variant names follow shadcn; the app's
 * friendlier wrapper (loading state, icons, "primary"/"danger" names) is components/ui/button.tsx.
 */
const buttonVariants = cva(
  [
    "pressable motion-host relative inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-semibold outline-none",
    "focus-visible:ring-[3px] focus-visible:ring-ring/30",
    "disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0",
  ],
  {
    variants: {
      // Flat, no shadows. default = inverted ink; secondary = filled grey pill; outline = bordered.
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary-hover",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-danger-hover focus-visible:ring-destructive/30",
        "destructive-soft":
          "bg-danger-soft text-danger-soft-fg hover:bg-destructive hover:text-destructive-foreground focus-visible:ring-destructive/30",
        outline: "border border-border bg-transparent text-fg hover:bg-surface-hover",
        secondary: "bg-surface-active text-fg hover:bg-border-strong",
        ghost: "text-fg hover:bg-surface-hover",
        link: "text-fg underline underline-offset-4 decoration-border-strong hover:decoration-fg",
      },
      size: {
        default: "h-9 gap-2 rounded-lg px-3.5 text-sm",
        xs: "h-6 gap-1 rounded-md px-2 text-xs",
        sm: "h-8 gap-1.5 rounded-md px-3 text-xs",
        lg: "h-11 gap-2 rounded-lg px-5 text-[15px]",
        icon: "size-9 rounded-lg",
        "icon-xs": "size-6 rounded-md",
        "icon-sm": "size-8 rounded-md",
        "icon-lg": "size-11 rounded-lg",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
